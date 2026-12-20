import type { CaseResult, EvalResult } from "./runner.ts";
import { SCORER_NAMES } from "./scorers.ts";

const pct = (rate: number | null) => (rate === null ? "n/a" : `${Math.round(rate * 100)}%`);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const mark = (pass: boolean | null | undefined) => (pass === null || pass === undefined ? "–" : pass ? "✓" : "✗");
const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");

function caseRow(c: CaseResult): string {
  const marks = SCORER_NAMES.map((name) => mark(c.scores.find((s) => s.scorer === name)?.pass));
  const d = c.diagnosis;
  return `| ${c.case_id} | ${c.passed ? "**pass**" : "fail"} | ${marks.join(" | ")} | ${d ? d.root_cause : c.failure_reason ?? "failed"} | ${d ? d.confidence : "–"} | ${c.totals.tool_calls} | ${secs(c.totals.wall_ms)} |`;
}

/** The human-readable side of a result file. Every number comes from the JSON next to it. */
export function renderMarkdown(r: EvalResult): string {
  const s = r.summary;
  const o = r.options;
  const lines = [
    `# Eval run: ${r.label}`,
    "",
    `- Started: ${r.started_at}, finished: ${r.finished_at}`,
    `- Git: \`${r.git.sha.slice(0, 7)}\`${r.git.dirty ? " (uncommitted changes)" : ""}`,
    `- Model: ${r.provider} \`${r.model}\`, temperature ${o.temperature}, seed ${o.seed}, num_ctx ${o.numCtx}, think ${o.think ? "on" : "off"}`,
    `- Prompt version: ${r.prompt_version}; max ${r.limits.maxTurns} turns; human review below confidence ${r.routing_policy.confidenceThreshold} or for ${r.routing_policy.riskyActions.join(", ")}`,
    "",
    "## Summary",
    "",
    `Cases passed (every applicable scorer): **${s.passed}/${s.cases}** (${pct(s.pass_rate)}). Runs without a diagnosis: ${s.failed_runs}.`,
    "",
    "| Scorer | Passed | Rate |",
    "|---|---|---|",
    ...SCORER_NAMES.map((n) => `| ${n} | ${s.scorers[n].passed}/${s.scorers[n].applicable} | ${pct(s.scorers[n].rate)} |`),
    "",
    `Calibration (Brier, lower is better): ${s.calibration.brier === null ? "n/a" : s.calibration.brier.toFixed(3)} over ${s.calibration.n} diagnoses${s.calibration.excluded ? `, ${s.calibration.excluded} runs without one left out` : ""}.`,
    "",
    `Tool calls: ${s.tool_calls} (${s.invalid_tool_calls} invalid, ${s.normalized_tool_calls} normalized). Tokens: ${s.input_tokens} in / ${s.output_tokens} out. Time: ${secs(s.wall_ms)} total, ${secs(s.mean_case_wall_ms)} per case.`,
    "",
    "## Cases",
    "",
    `| Case | Result | ${SCORER_NAMES.join(" | ")} | Root cause | Confidence | Calls | Time |`,
    `|---|---|${SCORER_NAMES.map(() => "---").join("|")}|---|---|---|---|`,
    ...r.cases.map(caseRow),
    "",
  ];
  const failures = r.cases.filter((c) => !c.passed);
  if (failures.length > 0) {
    lines.push("## Failures", "");
    for (const c of failures) {
      lines.push(`### ${c.case_id}`, "");
      for (const sc of c.scores.filter((x) => x.pass === false)) lines.push(`- **${sc.scorer}**: ${cell(sc.detail)}`);
      if (c.diagnosis) lines.push(`- summary: ${cell(c.diagnosis.summary)}`);
      lines.push("");
    }
  }
  return `${lines.join("\n")}\n`;
}
