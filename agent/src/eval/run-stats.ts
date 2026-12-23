// Per-run statistics of an eval result that its summary does not store: latency percentiles, tokens per run.
import type { EvalResult } from "./result.ts";

/** Nearest-rank percentile of an ascending list; null for an empty list. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i] ?? null;
}

export interface RunStats {
  /** Wall time of one run of the agent, from first model call to diagnosis or failure. */
  latency_ms: { p50: number | null; p95: number | null };
  tokens_per_run: { input: number; output: number } | null;
}

export function runStats(result: Pick<EvalResult, "cases" | "summary">): RunStats {
  const latencies = result.cases.map((c) => c.totals.wall_ms).sort((a, b) => a - b);
  const n = result.cases.length;
  return {
    latency_ms: { p50: percentile(latencies, 50), p95: percentile(latencies, 95) },
    tokens_per_run: n ? { input: Math.round(result.summary.input_tokens / n), output: Math.round(result.summary.output_tokens / n) } : null,
  };
}
