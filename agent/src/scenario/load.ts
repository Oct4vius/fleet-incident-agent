import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { readJsonFile, readJsonFileIfExists } from "../shared/json-file.ts";
import { checkScenarioIntegrity } from "./integrity.ts";
import {
  FleetSnapshot,
  Runbooks,
  ScenarioFile,
  ScenarioSource,
  type Expected,
  type FleetBlock,
  type ScenarioWorld,
} from "./schema.ts";

export const SCENARIOS_DIR = fileURLToPath(new URL("../../../data/scenarios/", import.meta.url));
export const RUNBOOKS_DIR = fileURLToPath(new URL("../../../data/runbooks/", import.meta.url));
/** Fleet snapshots, written by `go run ./cmd/sim export` in sim/. */
export const FLEET_DIR = fileURLToPath(new URL("../../../data/fleet/", import.meta.url));

export interface LoadedScenario {
  /** What the tools are allowed to see. */
  world: ScenarioWorld;
  /** Ground truth for the eval. Never hand this to a tool or the model. */
  expected: Expected;
  /** The simulator's input, for loading this scenario into it. Never hand this to a tool or the model either. */
  fleet: FleetBlock | null;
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

function parsed<T>(schema: z.ZodType<T>, raw: unknown, what: string): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new ScenarioError(`Invalid ${what}:\n${z.prettifyError(result.error)}`);
  return result.data;
}

/**
 * Join a scenario file with its fleet snapshot into one ScenarioFile: the snapshot supplies the
 * robots and their telemetry. Returns the fleet block separately, so it can be kept from the tools.
 */
export function assembleScenario(source: ScenarioSource, snapshot: FleetSnapshot): { scenario: ScenarioFile; fleet: FleetBlock } {
  const problems = [
    ...(snapshot.scenario_id === source.id ? [] : [`snapshot is for ${snapshot.scenario_id}`]),
    ...(Date.parse(snapshot.now) === Date.parse(source.now) ? [] : [`snapshot clock ${snapshot.now} differs from ${source.now}`]),
    ...Object.keys(snapshot.telemetry)
      .filter((robot) => Object.hasOwn(source.metrics, robot))
      .map((robot) => `metrics for ${robot} belong in the fleet snapshot, not the scenario file`),
  ];
  if (problems.length > 0) throw inconsistent(source.id, problems);
  const { fleet, ...rest } = source;
  // Robot telemetry in robot order, so every FleetData lists targets the same way.
  const telemetry = Object.fromEntries(
    snapshot.robots.filter((r) => snapshot.telemetry[r.id]).map((r) => [r.id, snapshot.telemetry[r.id]!]),
  );
  return { scenario: { ...rest, robots: snapshot.robots, metrics: { ...source.metrics, ...telemetry } }, fleet };
}

/**
 * Validate raw scenario JSON, add the shared runbooks, and split it into
 * the tool-visible world and the hidden expectations.
 */
export function parseScenario(raw: unknown, runbooks: Runbooks, source = "<inline>", fleet: FleetBlock | null = null): LoadedScenario {
  const scenario = parsed(ScenarioFile, raw, `scenario ${source}`);
  const problems = checkScenarioIntegrity(scenario);
  if (problems.length > 0) throw inconsistent(source, problems);
  const { expected, runbook_overrides: overrides = {}, ...rest } = scenario;
  const unknown = Object.keys(overrides).filter((topic) => !Object.hasOwn(runbooks, topic));
  if (unknown.length > 0) {
    throw inconsistent(source, [`runbook_overrides may only replace existing topics; unknown: ${unknown.join(", ")}`]);
  }
  return { world: { ...rest, runbooks: { ...structuredClone(runbooks), ...overrides } }, expected, fleet };
}

/** Load `<dir>/<id>.json` with its fleet snapshot, and check that the file declares the same id. */
export async function loadScenarioById(
  id: string,
  dir: string = SCENARIOS_DIR,
  runbooks?: Runbooks,
  fleetDir: string = FLEET_DIR,
): Promise<LoadedScenario> {
  const path = join(dir, `${id}.json`);
  const snapshotPath = join(fleetDir, `${id}.json`);
  const source = parsed(ScenarioSource, await readJsonFile(path), `scenario ${path}`);
  const rawSnapshot = await readJsonFileIfExists(snapshotPath);
  if (rawSnapshot === null) {
    throw new ScenarioError(`No fleet snapshot ${snapshotPath}: run \`go run ./cmd/sim export\` in sim/`);
  }
  const snapshot = parsed(FleetSnapshot, rawSnapshot, `fleet snapshot ${snapshotPath}`);
  const { scenario: assembled, fleet } = assembleScenario(source, snapshot);
  const scenario = parseScenario(assembled, runbooks ?? (await loadRunbooks()), path, fleet);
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
