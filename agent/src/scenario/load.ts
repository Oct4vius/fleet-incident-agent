import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { checkScenarioIntegrity } from "./integrity.ts";
import { Runbooks, ScenarioFile, type Expected, type ScenarioWorld } from "./schema.ts";

export const SCENARIOS_DIR = fileURLToPath(new URL("../../../data/scenarios/", import.meta.url));
export const RUNBOOKS_DIR = fileURLToPath(new URL("../../../data/runbooks/", import.meta.url));

export interface LoadedScenario {
  /** What the tools are allowed to see. */
  world: ScenarioWorld;
  /** Ground truth for the eval. Never hand this to a tool or the model. */
  expected: Expected;
}

export class ScenarioError extends Error {
  override name = "ScenarioError";
}

/** Load the shared runbook library: one `<topic>.md` file per topic. */
export async function loadRunbooks(dir: string = RUNBOOKS_DIR): Promise<Runbooks> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  const entries = await Promise.all(
    files.map(async (f) => [f.slice(0, -".md".length), (await readFile(join(dir, f), "utf8")).trim()] as const),
  );
  const result = Runbooks.safeParse(Object.fromEntries(entries));
  if (!result.success) throw new ScenarioError(`Invalid runbooks in ${dir}:\n${z.prettifyError(result.error)}`);
  return result.data;
}

/**
 * Validate raw scenario JSON, add the shared runbooks, and split it into
 * the tool-visible world and the hidden expectations.
 */
export function parseScenario(raw: unknown, runbooks: Runbooks, source = "<inline>"): LoadedScenario {
  const result = ScenarioFile.safeParse(raw);
  if (!result.success) {
    throw new ScenarioError(`Invalid scenario ${source}:\n${z.prettifyError(result.error)}`);
  }
  const problems = checkScenarioIntegrity(result.data);
  if (problems.length > 0) {
    throw new ScenarioError(`Inconsistent scenario ${source}:\n- ${problems.join("\n- ")}`);
  }
  const { expected, runbook_overrides: overrides = {}, ...rest } = result.data;
  const unknown = Object.keys(overrides).filter((topic) => !Object.hasOwn(runbooks, topic));
  if (unknown.length > 0) {
    throw new ScenarioError(
      `Inconsistent scenario ${source}:\n- runbook_overrides may only replace existing topics; unknown: ${unknown.join(", ")}`,
    );
  }
  return { world: { ...rest, runbooks: { ...structuredClone(runbooks), ...overrides } }, expected };
}

/** Load `<dir>/<id>.json` and check that the file declares the same id. */
export async function loadScenarioById(
  id: string,
  dir: string = SCENARIOS_DIR,
  runbooks?: Runbooks,
): Promise<LoadedScenario> {
  const path = join(dir, `${id}.json`);
  const text = await readFile(path, "utf8");
  const scenario = parseScenario(JSON.parse(text) as unknown, runbooks ?? (await loadRunbooks()), path);
  if (scenario.world.id !== id) {
    throw new ScenarioError(`File ${id}.json declares id ${scenario.world.id}`);
  }
  return scenario;
}

/** Load every *.json scenario in a directory, sorted by file name. Each file must be named `<id>.json`. */
export async function loadAllScenarios(dir: string = SCENARIOS_DIR): Promise<LoadedScenario[]> {
  const runbooks = await loadRunbooks();
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map((f) => loadScenarioById(f.slice(0, -".json".length), dir, runbooks)));
}
