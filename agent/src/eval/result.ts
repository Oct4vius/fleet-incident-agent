// The shape of an eval result file, and how one run of the agent becomes a row in it.
import type { Limits } from "../agent/loop.ts";
import type { RoutingPolicy } from "../agent/routing.ts";
import type { Trace } from "../agent/trace.ts";
import type { FleetSource } from "../fleet/source.ts";
import type { ChatOptions } from "../llm/provider.ts";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";
import type { LoadedCase } from "./case.ts";
import { type Calibration, casePassed, type Score, type ScorerName, scoreCase } from "./scorers.ts";

export interface GitInfo {
  sha: string;
  /** Uncommitted changes outside evals/results when the run started. */
  dirty: boolean;
}

/** Everything that must match for an interrupted run to be resumed. */
export interface RunHeader {
  /** 2 added repetitions. Version 1 files are read as one repetition (see normalizeResult). */
  result_version: 2;
  label: string;
  started_at: string;
  git: GitInfo;
  provider: string;
  model: string;
  options: ChatOptions;
  prompt_version: string;
  limits: Limits;
  routing_policy: RoutingPolicy;
  case_ids: string[];
  /** Runs per case. Repetition r (1-based) uses seed options.seed + r - 1. */
  repeat: number;
  /** Where the robots came from. Absent in results from before the simulator: hand-written fixtures. */
  fleet?: FleetSource["kind"];
}

/** How a result's robot source reads in reports. */
export const fleetLabel = (r: Pick<RunHeader, "fleet">): string => r.fleet ?? "hand-written fixtures";

export interface CaseResult {
  case_id: string;
  /** 1-based. */
  repetition: number;
  scenario_id: string;
  tags: string[];
  passed: boolean;
  scores: Score[];
  status: Trace["status"];
  failure_reason: Trace["failure_reason"];
  expected_root_cause: string;
  diagnosis: Diagnosis | null;
  routed_to_human: boolean | null;
  routing_reasons: string[];
  proposals: Trace["proposals"];
  /** Arguments as validated, without results: the full results are in the trace file. */
  tool_calls: { call_id: string; name: string; arguments: unknown; ok: boolean; failure: string | null; normalized: string[] }[];
  totals: Trace["totals"];
  warnings: string[];
  // Repeated per case, as the brief asks, so a single case can be read on its own.
  model: string;
  seed: number;
  temperature: number;
  git_sha: string;
  prompt_version: string;
  /** Relative to the repo root. Traces are not committed. */
  trace_file: string | null;
}

export interface ScorerSummary {
  applicable: number;
  passed: number;
  rate: number | null;
}

export interface CaseStat {
  case_id: string;
  passed: number;
  runs: number;
}

export interface Summary {
  /** Distinct cases. */
  cases: number;
  /** cases x repetitions. Every rate below is over runs. */
  runs: number;
  runs_passed: number;
  run_pass_rate: number;
  /** Cases that passed in every repetition. */
  cases_always_passed: number;
  per_case: CaseStat[];
  scorers: Record<ScorerName, ScorerSummary>;
  calibration: Calibration;
  failed_runs: number;
  tool_calls: number;
  invalid_tool_calls: number;
  normalized_tool_calls: number;
  input_tokens: number;
  output_tokens: number;
  model_latency_ms: number;
  wall_ms: number;
  mean_run_wall_ms: number;
}

export interface EvalResult extends RunHeader {
  finished_at: string;
  summary: Summary;
  cases: CaseResult[];
}

/** Score one finished run and keep what the result file needs from its trace. */
export function toCaseResult(
  loaded: LoadedCase,
  trace: Trace,
  header: Pick<RunHeader, "git">,
  traceFile: string | null,
  repetition = 1,
): CaseResult {
  const scores = scoreCase(loaded.case, loaded.expected, trace);
  return {
    case_id: loaded.case.id,
    repetition,
    scenario_id: loaded.case.scenario,
    tags: loaded.case.tags,
    passed: casePassed(scores),
    scores,
    status: trace.status,
    failure_reason: trace.failure_reason,
    expected_root_cause: loaded.expected.root_cause,
    diagnosis: trace.diagnosis,
    routed_to_human: trace.routing?.needsHuman ?? null,
    routing_reasons: trace.routing?.reasons ?? [],
    proposals: trace.proposals,
    tool_calls: trace.steps
      .filter((s) => s.kind === "tool_call")
      .map((s) => ({ call_id: s.call_id, name: s.name, arguments: s.arguments, ok: s.ok, failure: s.failure, normalized: s.normalized })),
    totals: trace.totals,
    warnings: trace.warnings,
    model: trace.model,
    seed: trace.options.seed,
    temperature: trace.options.temperature,
    git_sha: header.git.sha,
    prompt_version: trace.prompt_version,
    trace_file: traceFile,
  };
}
