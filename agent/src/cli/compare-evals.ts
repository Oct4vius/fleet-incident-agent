// Compare two eval result files: settings that changed, per-scorer deltas, cases that flipped.
// Usage: npm run eval:compare -- evals/results/<a>.json evals/results/<b>.json [--out evals/results/compare.md]
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { compareResults, renderComparison } from "../eval/compare.ts";
import { normalizeResult } from "../eval/result-files.ts";
import { readJsonFile } from "../shared/json-file.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
// npm runs the workspace script from agent/, so resolve paths against where the user typed the command.
const base = process.env.INIT_CWD ?? process.cwd();
if (positionals.length !== 2) {
  console.error("usage: npm run eval:compare -- <a.json> <b.json> [--out file.md]");
  process.exit(1);
}
const [a, b] = await Promise.all(
  positionals.map(async (p) => normalizeResult(await readJsonFile(resolve(base, p)))),
);
const report = renderComparison(compareResults(a!, b!));
process.stdout.write(report);
if (values.out) {
  await writeFile(resolve(base, values.out), report, "utf8");
  console.log(`\nwrote ${values.out}`);
}
