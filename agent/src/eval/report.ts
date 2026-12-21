import type { CaseResult, EvalResult } from "./runner.ts";
import { SCORER_NAMES } from "./scorers.ts";

export const pct = (rate: number | null) => (rate === null ? "n/a" : `${Math.round(rate * 100)}%`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");

/** "2/3" for one scorer over a case's runs, "–" when it does not apply. */
function ratio(runs: readonly CaseResult[], scorer: string): string {
  const applicable = runs.map((r) => r.scores.find((s) => s.scorer === scorer)).filter((s) => s && s.pass !== null);
  if (applicable.length === 0) return "–";
  return `${applicable.filter((s) => s?.pass).length}/${applicable.length}`;
}

function caseRow(id: string, runs: readonly CaseResult[]): string {
  const passed = runs.filter((r) => r.passed).length;
  const answers = runs.map((r) => r.diagnosis?.root_cause ?? r.failure_reason ?? "failed");
  const confidences = runs.map((r) => (r.diagnosis ? String(r.diagnosis.confidence) : "–"));
  const calls = runs.map((r) => r.totals.tool_calls);
  const wall = runs.reduce((a, r) => a + r.totals.wall_ms, 0) / runs.length;
  const result = passed === runs.length ? `**${passed}/${runs.length}**` : `${passed}/${runs.length}`;
  return `| ${id} | ${result} | ${SCORER_NAMES.map((n) => ratio(runs, n)).join(" | ")} | ${[...new Set(answers)].join(", ")} | ${confidences.join(", ")} | ${calls.join(", ")} | ${secs(wall)} |`;
}

/** The human-readable side of a result file. Every number comes from the JSON next to it. */
export function renderMarkdown(r: EvalResult): string {
  const s = r.summary;
  const o = r.options;
  const seeds = r.repeat > 1 ? `seeds ${o.seed}-${o.seed + r.repeat - 1}` : `seed ${o.seed}`;
  const byCase = r.case_ids.map((id) => [id, r.cases.filter((c) => c.case_id === id)] as const).filter(([, runs]) => runs.length);
  const lines = [
    `# Eval run: ${r.label}`,
    "",
    `- Started: ${r.started_at}, finished: ${r.finished_at}`,
    `- Git: \`${r.git.sha.slice(0, 7)}\`${r.git.dirty ? " (uncommitted changes)" : ""}`,
    `- Model: ${r.provider} \`${r.model}\`, temperature ${o.temperature}, ${seeds}, num_ctx ${o.numCtx}, think ${o.think ? "on" : "off"}`,
    `- ${s.cases} cases × ${r.repeat} ${r.repeat === 1 ? "run" : "runs"} = ${s.runs} runs`,
    `- Prompt version: ${r.prompt_version}; max ${r.limits.maxTurns} turns; human review below confidence ${r.routing_policy.confidenceThreshold} or for ${r.routing_policy.riskyActions.join(", ")}`,
    "",
    "## Summary",
    "",
    `Runs passed (every applicable scorer): **${s.runs_passed}/${s.runs}** (${pct(s.run_pass_rate)}). Cases passed in every run: ${s.cases_always_passed}/${s.cases}. Runs without a diagnosis: ${s.failed_runs}.`,
    "",
    "| Scorer | Passed | Rate |",
    "|---|---|---|",
    ...SCORER_NAMES.map((n) => `| ${n} | ${s.scorers[n].passed}/${s.scorers[n].applicable} | ${pct(s.scorers[n].rate)} |`),
    "",
    `Calibration (Brier, lower is better): ${s.calibration.brier === null ? "n/a" : s.calibration.brier.toFixed(3)} over ${s.calibration.n} diagnoses${s.calibration.excluded ? `, ${s.calibration.excluded} runs without one left out` : ""}.`,
    "",
    `Tool calls: ${s.tool_calls} (${s.invalid_tool_calls} invalid, ${s.normalized_tool_calls} normalized). Tokens: ${s.input_tokens} in / ${s.output_tokens} out. Time: ${secs(s.wall_ms)} total, ${secs(s.mean_run_wall_ms)} per run.`,
    "",
    "## Cases",
    "",
    `| Case | Passed | ${SCORER_NAMES.join(" | ")} | Answers | Confidence | Calls | Time/run |`,
    `|---|---|${SCORER_NAMES.map(() => "---").join("|")}|---|---|---|---|`,
    ...byCase.map(([id, runs]) => caseRow(id, runs)),
    "",
  ];
  const failures = r.cases.filter((c) => !c.passed);
  if (failures.length > 0) {
    lines.push("## Failures", "");
    for (const c of failures) {
      lines.push(`### ${c.case_id}${r.repeat > 1 ? ` (run ${c.repetition}, seed ${c.seed})` : ""}`, "");
      for (const sc of c.scores.filter((x) => x.pass === false)) lines.push(`- **${sc.scorer}**: ${cell(sc.detail)}`);
      if (c.diagnosis) lines.push(`- summary: ${cell(c.diagnosis.summary)}`);
      lines.push("");
    }
  }
  return `${lines.join("\n")}\n`;
}
