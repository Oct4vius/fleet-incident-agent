import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { newRunId, runIncident } from "../agent/loop.ts";
import { type Trace, type TraceStep, writeTrace } from "../agent/trace.ts";
import { type ActionExecutor, type FleetSource, snapshotSource } from "../fleet/source.ts";
import type { LlmProvider } from "../llm/provider.ts";
import { type LoadedScenario, loadScenarioById } from "../scenario/load.ts";
import type { Alert } from "../scenario/schema.ts";
import { readJsonFileIfExists, writeJsonFile } from "../shared/json-file.ts";
import { errorMessage } from "../shared/text.ts";
import type { Decision, IncidentDetail, IncidentSummary, ProviderKind } from "./api-types.ts";
import { ConflictError, NotFoundError } from "./errors.ts";

/** Runs started from the console. Kept apart from traces/, where eval runs write hundreds of traces. */
export const INCIDENTS_DIR = fileURLToPath(new URL("../../../incidents/", import.meta.url));

const RUN_ID = /^[\w.-]+$/;

/** The files of one incident are <run_id><suffix>. writeTrace names the trace <run_id>.json. */
const TRACE = ".json";
const META = ".meta.json";
const DECISION = ".decision.json";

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
export interface IncidentStoreOptions {
  /** Where runs read robots from and where approved actions run. Defaults to the committed snapshot. */
  fleet?: FleetSource & ActionExecutor;
  scenarioById?: (id: string) => Promise<LoadedScenario>;
}

export class IncidentStore {
  readonly #dir: string;
  readonly #fleet: FleetSource & ActionExecutor;
  readonly #scenarioById: (id: string) => Promise<LoadedScenario>;
  #running: Running | null = null;
  /** The promise of the current run, so tests can wait for it. */
  current: Promise<void> | null = null;

  constructor(dir: string = INCIDENTS_DIR, options: IncidentStoreOptions = {}) {
    this.#dir = dir;
    this.#fleet = options.fleet ?? snapshotSource;
    this.#scenarioById = options.scenarioById ?? ((id) => loadScenarioById(id));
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
        await this.#writeJson(runId, META, meta);
        const trace = await this.#fleet.withFleet(scenario, (fleet) =>
          runIncident({
            provider,
            fleet,
            scenarioId: world.id,
            incidentId: world.alert.incident_id,
            runId,
            onStep: (step) => running.steps.push(step),
          }),
        );
        await writeTrace(trace, this.#dir);
      } catch (err) {
        // runIncident turns model and provider failures into a failed trace; reaching here is a bug.
        await this.#writeJson(runId, META, { ...meta, error: errorMessage(err) });
      } finally {
        this.#running = null;
      }
    })();
    return runId;
  }

  async list(): Promise<IncidentSummary[]> {
    const files = await readdir(this.#dir).catch(() => [] as string[]);
    const ids = files.filter((f) => f.endsWith(META)).map((f) => f.slice(0, -META.length));
    const all = await Promise.all(ids.map((id) => this.get(id).then((d) => d.summary)));
    return all.sort((a, b) => b.started_at.localeCompare(a.started_at));
  }

  async get(runId: string): Promise<IncidentDetail> {
    if (!RUN_ID.test(runId)) throw new NotFoundError(`No incident ${runId}`);
    const running = this.#running?.meta.run_id === runId ? this.#running : null;
    const meta = running?.meta ?? (await this.#readJson<Meta>(runId, META));
    if (!meta) throw new NotFoundError(`No incident ${runId}`);
    const trace = running ? null : await this.#readJson<Trace>(runId, TRACE);
    const decision = await this.#readJson<Decision>(runId, DECISION);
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

  /**
   * Approve or reject a routed incident, once. Approving runs the recommended action in the
   * fleet simulator when the simulator can do it; otherwise the decision is only recorded.
   */
  async decide(runId: string, decision: Decision["decision"], note: string | null): Promise<Decision> {
    const detail = await this.get(runId);
    if (detail.summary.status !== "needs_human") {
      throw new ConflictError(`Incident ${runId} is ${detail.summary.status}; only incidents that need a human can be decided.`);
    }
    if (detail.decision) throw new ConflictError(`Incident ${runId} was already ${detail.decision.decision}.`);
    const action = detail.trace?.diagnosis?.recommended_action;
    const execution =
      decision === "approved" && action
        ? await this.#scenarioById(detail.summary.scenario_id)
            .then((scenario) => this.#fleet.execute(scenario, action.action, action.target))
            .catch((err: unknown) => ({ executed: false, detail: `Approved, but running it failed: ${errorMessage(err)}` }))
        : { executed: false, detail: null };
    const record: Decision = {
      decision,
      note,
      decided_at: new Date().toISOString(),
      decided_by: "local-operator",
      executed: execution.executed,
      execution: execution.detail,
    };
    await this.#writeJson(runId, DECISION, record);
    return record;
  }

  async #readJson<T>(runId: string, suffix: string): Promise<T | null> {
    return (await readJsonFileIfExists(join(this.#dir, `${runId}${suffix}`))) as T | null;
  }

  #writeJson(runId: string, suffix: string, value: unknown): Promise<void> {
    return writeJsonFile(join(this.#dir, `${runId}${suffix}`), value);
  }
}
