// Reading the README and the result files its blocks name. Shared by the CLI that rewrites it and the test that checks it.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readJsonFile } from "../shared/json-file.ts";
import { REPO_ROOT } from "../shared/paths.ts";
import { blockSources, renderBlocks } from "./readme-results.ts";
import type { EvalResult } from "./result.ts";
import { normalizeResult } from "./result-files.ts";

export const README_PATH = join(REPO_ROOT, "README.md");

/** The README as it is, and as it should be with every results block regenerated. */
export async function readmeWithResults(): Promise<{ current: string; expected: string }> {
  const current = await readFile(README_PATH, "utf8");
  const results = new Map<string, EvalResult>();
  for (const path of new Set(blockSources(current).flat())) {
    results.set(path, normalizeResult(await readJsonFile(join(REPO_ROOT, path))));
  }
  return { current, expected: renderBlocks(current, (path) => results.get(path)!) };
}
