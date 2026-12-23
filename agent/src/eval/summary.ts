// Aggregate numbers over the runs of an eval: per scorer, per case and in total.
import type { CaseResult, CaseStat, ScorerSummary, Summary } from "./result.ts";
import { brierScore, SCORER_NAMES, type ScorerName } from "./scorers.ts";

/** How many runs one scorer applied to, and how many of those passed. */
export function tallyScorer(runs: readonly CaseResult[], scorer: ScorerName): { applicable: number; passed: number } {
  const applicable = runs.map((r) => r.scores.find((s) => s.scorer === scorer)).filter((s) => s && s.pass !== null);
  return { applicable: applicable.length, passed: applicable.filter((s) => s?.pass === true).length };
}

export function summarize(cases: readonly CaseResult[]): Summary {
  const sum = (f: (c: CaseResult) => number) => cases.reduce((acc, c) => acc + f(c), 0);
  const scorers = Object.fromEntries(
    SCORER_NAMES.map((name): [ScorerName, ScorerSummary] => {
      const { applicable, passed } = tallyScorer(cases, name);
      return [name, { applicable, passed, rate: applicable ? passed / applicable : null }];
    }),
  ) as Record<ScorerName, ScorerSummary>;
  const passed = cases.filter((c) => c.passed).length;
  const ids = [...new Set(cases.map((c) => c.case_id))];
  const per_case = ids.map((id): CaseStat => {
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
