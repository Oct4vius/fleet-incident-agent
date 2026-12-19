import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { checkScenarioIntegrity } from "./integrity.ts";
import { ScenarioFile, type Expected, type ScenarioWorld } from "./schema.ts";

export const SCENARIOS_DIR = fileURLToPath(new URL("../../../data/scenarios/", import.meta.url));

export interface LoadedScenario {
  /** What the tools are allowed to see. */
  world: ScenarioWorld;
  /** Ground truth for the eval. Never hand this to a tool or the model. */
  expected: Expected;
}

export class ScenarioError extends Error {
  override name = "ScenarioError";
}

/** Validate raw JSON and split it into the tool-visible world and the hidden expectations. */
export function parseScenario(raw: unknown, source = "<inline>"): LoadedScenario {
  const result = ScenarioFile.safeParse(raw);
  if (!result.success) {
    throw new ScenarioError(`Invalid scenario ${source}:\n${z.prettifyError(result.error)}`);
  }
  const problems = checkScenarioIntegrity(result.data);
  if (problems.length > 0) {
    throw new ScenarioError(`Inconsistent scenario ${source}:\n- ${problems.join("\n- ")}`);
  }
  const { expected, ...world } = result.data;
  return { world, expected };
}

export async function loadScenario(path: string): Promise<LoadedScenario> {
  const text = await readFile(path, "utf8");
  return parseScenario(JSON.parse(text) as unknown, path);
}

/** Load every *.json scenario in a directory, sorted by file name. Each file must be named `<id>.json`. */
export async function loadAllScenarios(dir: string = SCENARIOS_DIR): Promise<LoadedScenario[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(files.map((f) => loadScenarioById(f.slice(0, -".json".length), dir)));
}

/** Load `<dir>/<id>.json` and check that the file declares the same id. */
export async function loadScenarioById(id: string, dir: string = SCENARIOS_DIR): Promise<LoadedScenario> {
  const scenario = await loadScenario(join(dir, `${id}.json`));
  if (scenario.world.id !== id) {
    throw new ScenarioError(`File ${id}.json declares id ${scenario.world.id}`);
  }
  return scenario;
}
