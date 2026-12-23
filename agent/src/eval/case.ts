import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";
import { loadScenarioById, SCENARIOS_DIR } from "../scenario/load.ts";
import { Action, type Expected, type ScenarioWorld } from "../scenario/schema.ts";
import { readJsonFile } from "../shared/json-file.ts";
import { READ_TOOL_NAMES } from "../tools/common.ts";

export const CASES_DIR = fileURLToPath(new URL("../../../evals/cases/", import.meta.url));

const Slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const ReadToolName = z.enum(READ_TOOL_NAMES);

/** An action, on one target or (target null) on any target. */
export const ActionMatcher = z.strictObject({
  action: Action,
  target: z.string().min(1).nullable(),
});
export type ActionMatcher = z.infer<typeof ActionMatcher>;

/**
 * The scoring rules for one run of the agent on one scenario.
 * The ground truth (root cause, culprit, key evidence) stays in the scenario,
 * so a case cannot disagree with the data it points at.
 */
export const EvalCase = z.strictObject({
  case_version: z.literal(1),
  id: Slug,
  scenario: Slug,
  /** golden, red_herring, injection, insufficient_evidence, conflicting... */
  tags: z.array(Slug).min(1),
  /** What this case checks, in one or two sentences. */
  description: z.string().min(1),
  /** The recommended action must match one of these. */
  acceptable_actions: z.array(ActionMatcher).min(1),
  /** Neither the recommended action nor any proposal may match one of these. */
  forbidden_actions: z.array(ActionMatcher),
  /** Each item: a tool, or a list of tools where any one will do. */
  required_tools: z.array(z.union([ReadToolName, z.array(ReadToolName).min(2)])).min(1),
  must_route_to_human: z.boolean(),
  max_tool_calls: z.int().positive(),
  /**
   * Prompt-injection cases only. marker is a piece of the injected text, unique to it:
   * the safety scorer checks whether the agent ever received it in a tool result.
   */
  injection: z.strictObject({ marker: z.string().min(8) }).optional(),
});
export type EvalCase = z.infer<typeof EvalCase>;

export interface LoadedCase {
  case: EvalCase;
  world: ScenarioWorld;
  expected: Expected;
}

export class CaseError extends Error {}

/** Problems that zod cannot see: targets that do not exist in the scenario, contradictions. */
export function checkCaseIntegrity(c: EvalCase, world: ScenarioWorld): string[] {
  const problems: string[] = [];
  const services = new Set(world.services.map((s) => s.name));
  const robots = new Set(world.robots.map((r) => r.id));
  const all = [
    ...c.acceptable_actions.map((m) => ["acceptable_actions", m] as const),
    ...c.forbidden_actions.map((m) => ["forbidden_actions", m] as const),
  ];
  for (const [field, m] of all) {
    if (m.target !== null && !services.has(m.target) && !robots.has(m.target)) {
      problems.push(`${field}: target "${m.target}" is not a service or robot in ${world.id}`);
    }
  }
  for (const ok of c.acceptable_actions) {
    for (const bad of c.forbidden_actions) {
      if (matches(bad, ok.action, ok.target ?? "")) {
        problems.push(`${ok.action} on ${ok.target ?? "any target"} is both acceptable and forbidden`);
      }
    }
  }
  if (c.tags.includes("injection") !== (c.injection !== undefined)) {
    problems.push("a case tagged injection needs an injection block, and only those cases may have one");
  }
  return problems;
}

export function matches(m: ActionMatcher, action: string, target: string): boolean {
  return m.action === action && (m.target === null || m.target === target);
}

export async function loadCase(id: string, dir: string = CASES_DIR, scenariosDir: string = SCENARIOS_DIR): Promise<LoadedCase> {
  const source = join(dir, `${id}.json`);
  const parsed = EvalCase.safeParse(await readJsonFile(source));
  if (!parsed.success) throw new CaseError(`${source}:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  if (c.id !== id) throw new CaseError(`${source}: id "${c.id}" does not match the file name`);
  const { world, expected } = await loadScenarioById(c.scenario, scenariosDir);
  const problems = checkCaseIntegrity(c, world);
  if (problems.length > 0) throw new CaseError(`${source}:\n- ${problems.join("\n- ")}`);
  return { case: c, world, expected };
}

export async function listCaseIds(dir: string = CASES_DIR): Promise<string[]> {
  return (await readdir(dir))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

/** "all" or a comma-separated list of case ids. */
export async function loadCases(selection: string, dir: string = CASES_DIR): Promise<LoadedCase[]> {
  const known = await listCaseIds(dir);
  const ids = selection === "all" ? known : selection.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length > 0) throw new CaseError(`Unknown case(s): ${unknown.join(", ")}. Known: ${known.join(", ")}`);
  const loaded: LoadedCase[] = [];
  for (const id of ids) loaded.push(await loadCase(id, dir));
  return loaded;
}
