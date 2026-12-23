// The layout of evals/results/: where finished runs are written, how they are named and read back.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeJsonFile } from "../shared/json-file.ts";
import { renderMarkdown } from "./report.ts";
import type { EvalResult } from "./result.ts";
import { summarize } from "./summary.ts";

export const RESULTS_DIR = fileURLToPath(new URL("../../../evals/results/", import.meta.url));

/** Finished result files only: <timestamp>-<label>.json. Partial runs and compare reports are left out. */
export const RESULT_FILE_NAME = /^\d{4}-\d{2}-\d{2}T[\w-]+\.json$/;

/** <started_at with dashes for colons, no milliseconds>-<label>, e.g. 2026-12-21T05-06-02Z-baseline. */
function resultStem(r: Pick<EvalResult, "started_at" | "label">): string {
  return `${r.started_at.replaceAll(":", "-").replace(/\.\d+Z$/, "Z")}-${r.label}`;
}

/** Write <stem>.json and its Markdown report <stem>.md. */
export async function writeResultFiles(dir: string, result: EvalResult): Promise<{ jsonPath: string; mdPath: string }> {
  const stem = resultStem(result);
  const jsonPath = join(dir, `${stem}.json`);
  const mdPath = join(dir, `${stem}.md`);
  await writeJsonFile(jsonPath, result);
  await writeFile(mdPath, renderMarkdown(result), "utf8");
  return { jsonPath, mdPath };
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
