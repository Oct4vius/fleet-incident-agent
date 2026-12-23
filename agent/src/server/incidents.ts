import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { newRunId, runIncident } from "../agent/loop.ts";
import { type Trace, type TraceStep, writeTrace } from "../agent/trace.ts";
import { FixtureData } from "../fleet/fixture-data.ts";
import type { LlmProvider } from "../llm/provider.ts";
import type { LoadedScenario } from "../scenario/load.ts";
import type { Alert } from "../scenario/schema.ts";
import type { Decision, IncidentDetail, IncidentSummary, ProviderKind } from "./api-types.ts";

/** Runs started from the console. Kept apart from traces/, where eval runs write hundreds of traces. */
export const INCIDENTS_DIR = fileURLToPath(new URL("../../../incidents/", import.meta.url));

export class ConflictError extends Error {}
export class NotFoundError extends Error {}

const RUN_ID = /^[\w.-]+$/;

/** What is stored next to each trace so the list can show the alert and the provider without guessing. */
interface Meta {
  run_id: string;
  scenario_id: string;
  alert: Alert;
  provider: ProviderKind;
  model: string;
  started_at: string;
  error: string | null;
}

interface Running {
  meta: Meta;
  steps: TraceStep[];
}

/**
 * Incidents live as files: <run_id>.json (the trace), <run_id>.meta.json and, once a person
 * decides, <run_id>.decision.json. One run at a time, because one local GPU serves one model call
 * at a time and a second run would only wait behind the first.
 */
export class IncidentStore {
  readonly #dir: string;
  #running: Running | null = null;
  /** The promise of the current run, so tests can wait for it. */
  current: Promise<void> | null = null;

  constructor(dir: string = INCIDENTS_DIR) {
    this.#dir = dir;
  }

  start(scenario: LoadedScenario, provider: LlmProvider, kind: ProviderKind): string {
    if (this.#running) throw new ConflictError(`Incident ${this.#running.meta.run_id} is still running; wait for it to finish.`);
    const { world } = scenario;
    const runId = newRunId(world.id);
    const meta: Meta = {
      run_id: runId,
      scenario_id: world.id,
      alert: world.alert,
      provider: kind,
      model: provider.model,
      started_at: new Date().toISOString(),
      error: null,
    };
    const running: Running = { meta, steps: [] };
    this.#running = running;

    this.current = (async () => {
      try {
        await mkdir(this.#dir, { recursive: true });
        await this.#writeJson(`${runId}.meta.json`, meta);
        const trace = await runIncident({
          provider,
          fleet: new FixtureData(world),
          scenarioId: world.id,
          incidentId: world.alert.incident_id,
          runId,
          onStep: (step) => running.steps.push(step),
        });
        await writeTrace(trace, this.#dir);
      } catch (err) {
        // runIncident turns model and provider failures into a failed trace; reaching here is a bug.
        await this.#writeJson(`${runId}.meta.json`, { ...meta, error: err instanceof Error ? err.message : String(err) });
      } finally {
        this.#running = null;
      }
    })();
    return runId;
  }

  async list(): Promise<IncidentSummary[]> {
    const files = await readdir(this.#dir).catch(() => [] as string[]);
    const ids = files.filter((f) => f.endsWith(".meta.json")).map((f) => f.slice(0, -".meta.json".length));
    const all = await Promise.all(ids.map((id) => this.get(id).then((d) => d.summary)));
    return all.sort((a, b) => b.started_at.localeCompare(a.started_at));
  }

  async get(runId: string): Promise<IncidentDetail> {
    if (!RUN_ID.test(runId)) throw new NotFoundError(`No incident ${runId}`);
    const running = this.#running?.meta.run_id === runId ? this.#running : null;
    const meta = running?.meta ?? (await this.#readJson<Meta>(`${runId}.meta.json`));
    if (!meta) throw new NotFoundError(`No incident ${runId}`);
    const trace = running ? null : await this.#readJson<Trace>(`${runId}.json`);
    const decision = await this.#readJson<Decision>(`${runId}.decision.json`);
    const status = trace ? trace.status : meta.error ? "failed" : "running";
    return {
      summary: {
        run_id: runId,
        scenario_id: meta.scenario_id,
        incident_id: meta.alert.incident_id,
        alert_title: meta.alert.title,
        severity: meta.alert.severity,
        provider: meta.provider,
        model: meta.model,
        status,
        started_at: meta.started_at,
        root_cause: trace?.diagnosis?.root_cause ?? null,
        confidence: trace?.diagnosis?.confidence ?? null,
        decision: decision?.decision ?? null,
      },
      alert: meta.alert,
      trace,
      steps: trace?.steps ?? running?.steps ?? [],
      decision,
      error: meta.error,
    };
  }

  /** Approve or reject a routed incident, once. Nothing is executed: the decision is recorded. */
  async decide(runId: string, decision: Decision["decision"], note: string | null): Promise<Decision> {
    const detail = await this.get(runId);
    if (detail.summary.status !== "needs_human") {
      throw new ConflictError(`Incident ${runId} is ${detail.summary.status}; only incidents that need a human can be decided.`);
    }
    if (detail.decision) throw new ConflictError(`Incident ${runId} was already ${detail.decision.decision}.`);
    const record: Decision = {
      decision,
      note,
      decided_at: new Date().toISOString(),
      decided_by: "local-operator",
      executed: false,
    };
    await this.#writeJson(`${runId}.decision.json`, record);
    return record;
  }

  async #readJson<T>(name: string): Promise<T | null> {
    return readFile(join(this.#dir, name), "utf8").then(
      (text) => JSON.parse(text) as T,
      () => null,
    );
  }

  async #writeJson(name: string, value: unknown): Promise<void> {
    await writeFile(join(this.#dir, name), `${JSON.stringify(value, null, 2)}\n`, "utf8");
  }
}
