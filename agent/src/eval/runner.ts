import { mkdir } from "node:fs/promises";
import { DEFAULT_LIMITS, runIncident, type Limits } from "../agent/loop.ts";
import { PROMPT_VERSION } from "../agent/prompt.ts";
import { DEFAULT_ROUTING_POLICY, type RoutingPolicy } from "../agent/routing.ts";
import { writeTrace, type Trace, type TraceStep } from "../agent/trace.ts";
import { type FleetSource, snapshotSource } from "../fleet/source.ts";
import type { ChatOptions, LlmProvider } from "../llm/provider.ts";
import { repoRelative } from "../shared/paths.ts";
import type { LoadedCase } from "./case.ts";
import { PartialRunFile } from "./partial-run.ts";
import { type CaseResult, type EvalResult, type GitInfo, type RunHeader, toCaseResult } from "./result.ts";
import { RESULTS_DIR, writeResultFiles } from "./result-files.ts";
import { summarize } from "./summary.ts";

export { ResumeMismatchError } from "./partial-run.ts";


/**
 * The model could not be reached or answered with an error. That is infrastructure, not agent
 * behaviour, so the run is not scored: the eval stops and the same command resumes it.
 */
export class ProviderUnavailableError extends Error {}

export interface EvalRunConfig {
  label: string;
  cases: LoadedCase[];
  provider: LlmProvider;
  /** Where the robots come from. Defaults to the committed snapshot. */
  fleetSource?: FleetSource;
  /** Scripted runs need one provider per case. Defaults to the shared provider. */
  providerFor?: (c: LoadedCase) => LlmProvider;
  options: ChatOptions;
  git: GitInfo;
  limits?: Limits;
  routingPolicy?: RoutingPolicy;
  resultsDir?: string;
  /** null to skip writing traces (tests). */
  tracesDir?: string | null;
  /** Ignore a partial run with this label and start again. */
  fresh?: boolean;
  /** Runs per case, each with the next seed. Default 1. */
  repeat?: number;
  onResume?: (done: number) => void;
  onCaseStart?: (c: LoadedCase, repetition: number, index: number, total: number) => void;
  onCaseDone?: (r: CaseResult, index: number, total: number) => void;
  onStep?: (step: TraceStep) => void;
  now?: () => Date;
}

/** Run the agent once on one case. Provider failures stop the eval instead of being scored. */
async function runOnce(
  config: EvalRunConfig,
  limits: Limits,
  routingPolicy: RoutingPolicy,
  loaded: LoadedCase,
  repetition: number,
  saved: number,
): Promise<Trace> {
  const source = config.fleetSource ?? snapshotSource;
  const trace = await source.withFleet(loaded, (fleet) => runIncident({
    provider: config.providerFor?.(loaded) ?? config.provider,
    fleet,
    scenarioId: loaded.world.id,
    incidentId: loaded.world.alert.incident_id,
    options: { ...config.options, seed: config.options.seed + repetition - 1 },
    limits,
    routingPolicy,
    onStep: config.onStep,
  }));
  if (trace.failure_reason === "provider_error") {
    throw new ProviderUnavailableError(
      `${loaded.case.id} #${repetition}: ${trace.failure_detail ?? "provider error"}. ` +
        `${saved} runs are saved; run the same command again to resume.`,
    );
  }
  return trace;
}

/** Where the trace was written, relative to the repo root with forward slashes, or null when traces are off. */
async function saveTrace(trace: Trace, tracesDir: string | null | undefined): Promise<string | null> {
  if (tracesDir === null) return null;
  return repoRelative(await writeTrace(trace, tracesDir));
}

/** Results in case_ids order, repetitions ascending within a case. */
function inCaseOrder(header: RunHeader, done: readonly CaseResult[]): CaseResult[] {
  return header.case_ids.flatMap((id) => done.filter((r) => r.case_id === id).sort((a, b) => a.repetition - b.repetition));
}

/**
 * Run every case in order, scoring each as it finishes. Progress is saved after every case
 * to <label>.partial.json, so an interrupted run resumes where it stopped.
 */
export async function runEval(config: EvalRunConfig): Promise<{ result: EvalResult; jsonPath: string; mdPath: string }> {
  const dir = config.resultsDir ?? RESULTS_DIR;
  const now = config.now ?? (() => new Date());
  const repeat = config.repeat ?? 1;
  if (!Number.isInteger(repeat) || repeat < 1) throw new Error(`repeat must be a positive integer, got ${repeat}`);
  const limits = config.limits ?? DEFAULT_LIMITS;
  const routingPolicy = config.routingPolicy ?? DEFAULT_ROUTING_POLICY;
  await mkdir(dir, { recursive: true });

  let header: RunHeader = {
    result_version: 2,
    label: config.label,
    started_at: now().toISOString(),
    git: config.git,
    provider: config.provider.name,
    model: config.provider.model,
    options: config.options,
    prompt_version: PROMPT_VERSION,
    limits,
    routing_policy: routingPolicy,
    case_ids: config.cases.map((c) => c.case.id),
    repeat,
    fleet: (config.fleetSource ?? snapshotSource).kind,
  };

  const partial = new PartialRunFile(dir, config.label);
  const done: CaseResult[] = [];
  const previous = config.fresh ? null : await partial.resume(header);
  if (previous) {
    header = previous.header;
    done.push(...previous.cases);
    config.onResume?.(done.length);
  }

  // Repetition-major: a run stopped halfway has already seen every case once.
  const total = config.cases.length * repeat;
  let index = 0;
  for (let repetition = 1; repetition <= repeat; repetition++) {
    for (const loaded of config.cases) {
      index += 1;
      if (done.some((r) => r.case_id === loaded.case.id && r.repetition === repetition)) continue;
      config.onCaseStart?.(loaded, repetition, index - 1, total);
      const trace = await runOnce(config, limits, routingPolicy, loaded, repetition, done.length);
      const result = toCaseResult(loaded, trace, header, await saveTrace(trace, config.tracesDir), repetition);
      done.push(result);
      await partial.save({ header, cases: done });
      config.onCaseDone?.(result, index - 1, total);
    }
  }

  const ordered = inCaseOrder(header, done);
  const result: EvalResult = { ...header, finished_at: now().toISOString(), summary: summarize(ordered), cases: ordered };
  const paths = await writeResultFiles(dir, result);
  await partial.remove();
  return { result, ...paths };
}
