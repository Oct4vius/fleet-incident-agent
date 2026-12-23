// Results tables in the README, generated from committed eval result files so no number is typed by hand.
// A block in the README names its own sources:
//   <!-- results:<kind> evals/results/<file>.json [more files] -->  ...generated...  <!-- /results -->
import { brier, pct } from "./format.ts";
import type { EvalResult } from "./result.ts";
import { runStats } from "./run-stats.ts";
import { secs } from "../shared/text.ts";

/** A result file and the path it was read from, as written in the marker. */
export interface Source {
  path: string;
  result: EvalResult;
}

const ratio = (passed: number, total: number) => `${pct(total ? passed / total : null)} (${passed}/${total})`;
const count = (n: number) => n.toLocaleString("en-US");
const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");

/** One run in detail: every scorer, calibration, tokens and latency. */
function current([source]: Source[]): string {
  if (!source) throw new Error("results:current needs one result file");
  const { path, result: r } = source;
  const s = r.summary;
  const stats = runStats(r);
  const seeds = r.repeat > 1 ? `seeds ${r.options.seed}–${r.options.seed + r.repeat - 1}` : `seed ${r.options.seed}`;
  const rows = [
    ["Runs that passed every scorer", ratio(s.runs_passed, s.runs)],
    ["Cases that passed in every run", `${s.cases_always_passed}/${s.cases}`],
    ["Runs that ended without a diagnosis", `${s.failed_runs}/${s.runs}`],
    ...Object.entries(s.scorers).map(([name, sc]) => [`Scorer \`${name}\``, sc.applicable ? ratio(sc.passed, sc.applicable) : "n/a"]),
    ["Brier score of confidence (lower is better)", `${brier(s.calibration.brier)} over ${s.calibration.n} diagnoses`],
    ["Tokens per run (input / output)", stats.tokens_per_run ? `${count(stats.tokens_per_run.input)} / ${count(stats.tokens_per_run.output)}` : "n/a"],
    ["Agent time for the whole eval (sum of runs)", `${(r.cases.reduce((t, c) => t + c.totals.wall_ms, 0) / 60_000).toFixed(0)} min`],
    ["Wall time per run (p50 / p95)", `${stats.latency_ms.p50 === null ? "n/a" : secs(stats.latency_ms.p50)} / ${stats.latency_ms.p95 === null ? "n/a" : secs(stats.latency_ms.p95)}`],
  ];
  return [
    `Source: [\`${path}\`](${path}) · \`${r.model}\` · prompt ${r.prompt_version} · ${s.cases} cases × ${r.repeat} runs (${seeds}, temperature ${r.options.temperature}) · commit \`${r.git.sha.slice(0, 7)}\``,
    "",
    table(["Measure", "Result"], rows),
  ].join("\n");
}

/** Several runs side by side, oldest first: how the headline number moved. */
function history(sources: Source[]): string {
  const rows = [...sources]
    .sort((a, b) => a.result.started_at.localeCompare(b.result.started_at))
    .map(({ path, result: r }) => [
      `[${r.label}](${path})`,
      r.prompt_version,
      `${r.summary.cases} × ${r.repeat}`,
      ratio(r.summary.runs_passed, r.summary.runs),
      brier(r.summary.calibration.brier),
    ]);
  return table(["Run", "Prompt", "Cases × runs", "Runs passed", "Brier"], rows);
}

/** Block kinds; add one by adding a renderer here. */
export const RENDERERS: Record<string, (sources: Source[]) => string> = { current, history };

// Lazy body up to the first closing marker, so an empty block never runs into the next one.
const BLOCK = /(<!-- results:(\w+) ([^>]*?) -->)[\s\S]*?(<!-- \/results -->)/g;

/** The files each block in the text reads, in order. */
export function blockSources(text: string): string[][] {
  return [...text.matchAll(BLOCK)].map((m) => (m[3] ?? "").split(/\s+/).filter(Boolean));
}

/** The text with every block regenerated from its sources. `read` maps a marker path to its result. */
export function renderBlocks(text: string, read: (path: string) => EvalResult): string {
  return text.replace(BLOCK, (_all, open: string, kind: string, paths: string, close: string) => {
    const render = RENDERERS[kind];
    if (!render) throw new Error(`Unknown results block "${kind}". Kinds: ${Object.keys(RENDERERS).join(", ")}`);
    const sources = paths.split(/\s+/).filter(Boolean).map((path) => ({ path, result: read(path) }));
    return `${open}\n${render(sources)}\n${close}`;
  });
}
