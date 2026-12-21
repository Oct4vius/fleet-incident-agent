import { pct } from "./report.ts";
import type { EvalResult } from "./runner.ts";
import { SCORER_NAMES } from "./scorers.ts";

export interface CaseChange {
  case_id: string;
  a: { passed: number; runs: number };
  b: { passed: number; runs: number };
}

export interface Comparison {
  a: EvalResult;
  b: EvalResult;
  /** Settings that differ between the two runs: what the comparison is about. */
  changed: string[];
  scorers: { scorer: string; a: number | null; b: number | null }[];
  /** Cases in both runs whose pass rate went up or down. */
  improved: CaseChange[];
  regressed: CaseChange[];
  onlyInA: string[];
  onlyInB: string[];
}

const rateOf = (c: { passed: number; runs: number }) => c.passed / c.runs;

export function compareResults(a: EvalResult, b: EvalResult): Comparison {
  const settings = {
    model: (r: EvalResult) => r.model,
    prompt_version: (r: EvalResult) => r.prompt_version,
    options: (r: EvalResult) => JSON.stringify(r.options),
    limits: (r: EvalResult) => JSON.stringify(r.limits),
    routing_policy: (r: EvalResult) => JSON.stringify(r.routing_policy),
    repeat: (r: EvalResult) => String(r.repeat),
    git: (r: EvalResult) => r.git.sha,
  };
  const changed = Object.entries(settings)
    .filter(([, get]) => get(a) !== get(b))
    .map(([name, get]) => `${name}: ${get(a)} → ${get(b)}`);

  const inA = new Map(a.summary.per_case.map((c) => [c.case_id, c]));
  const inB = new Map(b.summary.per_case.map((c) => [c.case_id, c]));
  const both = [...inA.keys()].filter((id) => inB.has(id));
  const changes = both.map((id) => ({ case_id: id, a: inA.get(id)!, b: inB.get(id)! }));
  return {
    a,
    b,
    changed,
    scorers: SCORER_NAMES.map((n) => ({ scorer: n, a: a.summary.scorers[n].rate, b: b.summary.scorers[n].rate })),
    improved: changes.filter((c) => rateOf(c.b) > rateOf(c.a)),
    regressed: changes.filter((c) => rateOf(c.b) < rateOf(c.a)),
    onlyInA: [...inA.keys()].filter((id) => !inB.has(id)),
    onlyInB: [...inB.keys()].filter((id) => !inA.has(id)),
  };
}

const delta = (a: number | null, b: number | null) =>
  a === null || b === null ? "" : `${b >= a ? "+" : ""}${Math.round((b - a) * 100)} pp`;

/** Markdown report: settings that changed, per-scorer deltas, and the cases that flipped. */
export function renderComparison(c: Comparison): string {
  const { a, b } = c;
  const row = (name: string, x: string, y: string, d: string) => `| ${name} | ${x} | ${y} | ${d} |`;
  const brier = (r: EvalResult) => r.summary.calibration.brier;
  const fmtBrier = (v: number | null) => (v === null ? "n/a" : v.toFixed(3));
  const change = (x: CaseChange) => `- ${x.case_id}: ${x.a.passed}/${x.a.runs} → ${x.b.passed}/${x.b.runs}`;
  const lines = [
    `# Compare: ${a.label} → ${b.label}`,
    "",
    `- A: ${a.label}, ${a.started_at}, git \`${a.git.sha.slice(0, 7)}\`, prompt ${a.prompt_version}, ${a.summary.runs} runs`,
    `- B: ${b.label}, ${b.started_at}, git \`${b.git.sha.slice(0, 7)}\`, prompt ${b.prompt_version}, ${b.summary.runs} runs`,
    "",
    "Settings that changed:",
    ...(c.changed.length ? c.changed.map((x) => `- ${x}`) : ["- none (same settings: any difference is run-to-run noise)"]),
    "",
    "| Metric | A | B | Change |",
    "|---|---|---|---|",
    row("Runs passed", pct(a.summary.run_pass_rate), pct(b.summary.run_pass_rate), delta(a.summary.run_pass_rate, b.summary.run_pass_rate)),
    ...c.scorers.map((s) => row(s.scorer, pct(s.a), pct(s.b), delta(s.a, s.b))),
    row("Brier (lower is better)", fmtBrier(brier(a)), fmtBrier(brier(b)), ""),
    row("Runs without a diagnosis", String(a.summary.failed_runs), String(b.summary.failed_runs), ""),
    row(
      "Tool calls per run",
      (a.summary.tool_calls / a.summary.runs).toFixed(1),
      (b.summary.tool_calls / b.summary.runs).toFixed(1),
      "",
    ),
    row("Time per run", `${(a.summary.mean_run_wall_ms / 1000).toFixed(1)}s`, `${(b.summary.mean_run_wall_ms / 1000).toFixed(1)}s`, ""),
    "",
    `## Improved (${c.improved.length})`,
    "",
    ...(c.improved.length ? c.improved.map(change) : ["- none"]),
    "",
    `## Regressed (${c.regressed.length})`,
    "",
    ...(c.regressed.length ? c.regressed.map(change) : ["- none"]),
    "",
  ];
  if (c.onlyInA.length || c.onlyInB.length) {
    lines.push("## Not compared", "", `- only in A: ${c.onlyInA.join(", ") || "none"}`, `- only in B: ${c.onlyInB.join(", ") || "none"}`, "");
  }
  return `${lines.join("\n")}\n`;
}
