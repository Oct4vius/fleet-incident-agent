import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_LIMITS, runIncident, type Limits } from "../agent/loop.ts";
import { PROMPT_VERSION } from "../agent/prompt.ts";
import { DEFAULT_ROUTING_POLICY, type RoutingPolicy } from "../agent/routing.ts";
import { writeTrace, type Trace, type TraceStep } from "../agent/trace.ts";
import { FixtureData } from "../fleet/fixture-data.ts";
import type { ChatOptions, LlmProvider } from "../llm/provider.ts";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";
import type { LoadedCase } from "./case.ts";
import { renderMarkdown } from "./report.ts";
import { brierScore, casePassed, type Calibration, type Score, SCORER_NAMES, type ScorerName, scoreCase } from "./scorers.ts";

export const RESULTS_DIR = fileURLToPath(new URL("../../../evals/results/", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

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
}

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

interface Partial {
  header: RunHeader;
  cases: CaseResult[];
}

export class ResumeMismatchError extends Error {}

/**
 * The model could not be reached or answered with an error. That is infrastructure, not agent
 * behaviour, so the run is not scored: the eval stops and the same command resumes it.
 */
export class ProviderUnavailableError extends Error {}

export interface EvalRunConfig {
  label: string;
  cases: LoadedCase[];
  provider: LlmProvider;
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

const partialPath = (dir: string, label: string) => join(dir, `${label}.partial.json`);

/** Fields that must match to resume; started_at may differ. */
function sameRun(a: RunHeader, b: RunHeader): string[] {
  const keys = ["git", "provider", "model", "options", "prompt_version", "limits", "routing_policy", "case_ids", "repeat"] as const;
  return keys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

export function toCaseResult(
  loaded: LoadedCase,
  trace: Trace,
  header: RunHeader,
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

export function summarize(cases: readonly CaseResult[]): Summary {
  const sum = (f: (c: CaseResult) => number) => cases.reduce((acc, c) => acc + f(c), 0);
  const scorers = Object.fromEntries(
    SCORER_NAMES.map((name) => {
      const applicable = cases.map((c) => c.scores.find((s) => s.scorer === name)).filter((s) => s && s.pass !== null);
      const passed = applicable.filter((s) => s?.pass === true).length;
      return [name, { applicable: applicable.length, passed, rate: applicable.length ? passed / applicable.length : null }];
    }),
  ) as Record<ScorerName, ScorerSummary>;
  const passed = cases.filter((c) => c.passed).length;
  const ids = [...new Set(cases.map((c) => c.case_id))];
  const per_case = ids.map((id) => {
    const runs = cases.filter((c) => c.case_id === id);
    return { case_id: id, passed: runs.filter((c) => c.passed).length, runs: runs.length };
  });
  return {
    cases: ids.length,
    runs: cases.length,
    runs_passed: passed,
    run_pass_rate: cases.length ? passed / cases.length : 0,
    cases_always_passed: per_case.filter((c) => c.passed === c.runs).length,
    per_case,
    scorers,
    calibration: brierScore(
      cases.map((c) => ({ confidence: c.diagnosis?.confidence ?? null, correct: c.diagnosis?.root_cause === c.expected_root_cause })),
    ),
    failed_runs: cases.filter((c) => c.status === "failed").length,
    tool_calls: sum((c) => c.totals.tool_calls),
    invalid_tool_calls: sum((c) => c.totals.invalid_tool_calls),
    normalized_tool_calls: sum((c) => c.totals.normalized_tool_calls),
    input_tokens: sum((c) => c.totals.input_tokens),
    output_tokens: sum((c) => c.totals.output_tokens),
    model_latency_ms: sum((c) => c.totals.model_latency_ms),
    wall_ms: sum((c) => c.totals.wall_ms),
    mean_run_wall_ms: cases.length ? Math.round(sum((c) => c.totals.wall_ms) / cases.length) : 0,
  };
}

/**
 * Run every case in order, scoring each as it finishes. Progress is saved after every case
 * to <label>.partial.json, so an interrupted run resumes where it stopped.
 */
export async function runEval(config: EvalRunConfig): Promise<{ result: EvalResult; jsonPath: string; mdPath: string }> {
  const dir = config.resultsDir ?? RESULTS_DIR;
  const now = config.now ?? (() => new Date());
  const limits = config.limits ?? DEFAULT_LIMITS;
  const repeat = config.repeat ?? 1;
  if (!Number.isInteger(repeat) || repeat < 1) throw new Error(`repeat must be a positive integer, got ${repeat}`);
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
  };

  const partialFile = partialPath(dir, config.label);
  const done: CaseResult[] = [];
  if (!config.fresh) {
    const previous = await readFile(partialFile, "utf8").then((t) => JSON.parse(t) as Partial, () => null);
    if (previous) {
      const diff = sameRun(previous.header, header);
      if (diff.length > 0) {
        throw new ResumeMismatchError(
          `A partial run labelled "${config.label}" exists with a different ${diff.join(", ")}. ` +
            "Use another --label, or --fresh to discard it.",
        );
      }
      header = previous.header;
      done.push(...previous.cases);
      config.onResume?.(done.length);
    }
  }

  // Repetition-major: a run stopped halfway has already seen every case once.
  const total = config.cases.length * repeat;
  let index = 0;
  for (let repetition = 1; repetition <= repeat; repetition++) {
    for (const loaded of config.cases) {
      index += 1;
      if (done.some((r) => r.case_id === loaded.case.id && r.repetition === repetition)) continue;
      config.onCaseStart?.(loaded, repetition, index - 1, total);
      const trace = await runIncident({
        provider: config.providerFor?.(loaded) ?? config.provider,
        fleet: new FixtureData(loaded.world),
        scenarioId: loaded.world.id,
        incidentId: loaded.world.alert.incident_id,
        options: { ...config.options, seed: config.options.seed + repetition - 1 },
        limits,
        routingPolicy,
        onStep: config.onStep,
      });
      if (trace.failure_reason === "provider_error") {
        throw new ProviderUnavailableError(
          `${loaded.case.id} #${repetition}: ${trace.failure_detail ?? "provider error"}. ` +
            `${done.length} runs are saved; run the same command again to resume.`,
        );
      }
      const traceFile =
        config.tracesDir === null ? null : relative(REPO_ROOT, await writeTrace(trace, config.tracesDir)).replaceAll("\\", "/");
      const result = toCaseResult(loaded, trace, header, traceFile, repetition);
      done.push(result);
      await writeFile(partialFile, `${JSON.stringify({ header, cases: done } satisfies Partial, null, 2)}\n`, "utf8");
      config.onCaseDone?.(result, index - 1, total);
    }
  }

  const ordered = header.case_ids.flatMap((id) =>
    done.filter((r) => r.case_id === id).sort((a, b) => a.repetition - b.repetition),
  );
  const result: EvalResult = { ...header, finished_at: now().toISOString(), summary: summarize(ordered), cases: ordered };
  const stem = `${header.started_at.replaceAll(":", "-").replace(/\.\d+Z$/, "Z")}-${config.label}`;
  const jsonPath = join(dir, `${stem}.json`);
  const mdPath = join(dir, `${stem}.md`);
  await writeFile(jsonPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  await writeFile(mdPath, renderMarkdown(result), "utf8");
  await rm(partialFile, { force: true });
  return { result, jsonPath, mdPath };
}

/**
 * Read a result file of any version as the current shape: version 1 files had one run per case
 * and no repetition numbers. The summary is recomputed so both sides of a comparison agree.
 */
export function normalizeResult(raw: unknown): EvalResult {
  const r = raw as EvalResult & { result_version: number };
  const cases = r.cases.map((c) => ({ ...c, repetition: c.repetition ?? 1 }));
  return { ...r, result_version: 2, repeat: r.repeat ?? 1, cases, summary: summarize(cases) };
}
