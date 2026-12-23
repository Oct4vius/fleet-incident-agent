import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { readJsonFile } from "../shared/json-file.ts";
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

/** The names, without the extension, of the files in dir that end with it, sorted. */
async function baseNames(dir: string, extension: string): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(extension)).sort();
  return files.map((f) => f.slice(0, -extension.length));
}

const inconsistent = (source: string, problems: readonly string[]) =>
  new ScenarioError(`Inconsistent scenario ${source}:\n- ${problems.join("\n- ")}`);

/** Load the shared runbook library: one `<topic>.md` file per topic. */
export async function loadRunbooks(dir: string = RUNBOOKS_DIR): Promise<Runbooks> {
  const topics = await baseNames(dir, ".md");
  const entries = await Promise.all(
    topics.map(async (topic) => [topic, (await readFile(join(dir, `${topic}.md`), "utf8")).trim()] as const),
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
  if (problems.length > 0) throw inconsistent(source, problems);
  const { expected, runbook_overrides: overrides = {}, ...rest } = result.data;
  const unknown = Object.keys(overrides).filter((topic) => !Object.hasOwn(runbooks, topic));
  if (unknown.length > 0) {
    throw inconsistent(source, [`runbook_overrides may only replace existing topics; unknown: ${unknown.join(", ")}`]);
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
  const scenario = parseScenario(await readJsonFile(path), runbooks ?? (await loadRunbooks()), path);
  if (scenario.world.id !== id) {
    throw new ScenarioError(`File ${id}.json declares id ${scenario.world.id}`);
  }
  return scenario;
}

/** Load every *.json scenario in a directory, sorted by file name. Each file must be named `<id>.json`. */
export async function loadAllScenarios(dir: string = SCENARIOS_DIR, runbooks?: Runbooks): Promise<LoadedScenario[]> {
  const shared = runbooks ?? (await loadRunbooks());
  const ids = await baseNames(dir, ".json");
  return Promise.all(ids.map((id) => loadScenarioById(id, dir, shared)));
}
