// Write a seeded variant of a scenario to data/scenarios/<id>.json, for a person to edit and review.
// Usage: npm run scenario:variant -- --base bad-deploy-01 --id bad-deploy-02 --incident INC-1011 --seed 2 --title "..."
import { access, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import * as z from "zod";
import { formatScenarioJson } from "../scenario/format.ts";
import { checkScenarioIntegrity } from "../scenario/integrity.ts";
import { SCENARIOS_DIR } from "../scenario/load.ts";
import { ScenarioFile } from "../scenario/schema.ts";
import { makeVariant } from "../scenario/variant.ts";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    id: { type: "string" },
    incident: { type: "string" },
    seed: { type: "string" },
    title: { type: "string" },
    force: { type: "boolean", default: false },
  },
});

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

const need = (name: keyof typeof values) => (values[name] as string | undefined) ?? fail(`--${name} is required`);
const [baseId, id, incidentId, title] = [need("base"), need("id"), need("incident"), need("title")];
const seed = Number.parseInt(need("seed"), 10);
if (Number.isNaN(seed)) fail("--seed must be an integer");

const parsed = ScenarioFile.safeParse(JSON.parse(await readFile(join(SCENARIOS_DIR, `${baseId}.json`), "utf8")));
if (!parsed.success) fail(z.prettifyError(parsed.error));
const variant = makeVariant(parsed.data, { id, title, incidentId, seed });
const check = ScenarioFile.safeParse(variant);
if (!check.success) fail(z.prettifyError(check.error));
const problems = checkScenarioIntegrity(check.data);
if (problems.length) fail(problems.join("\n"));

const out = join(SCENARIOS_DIR, `${id}.json`);
const exists = await access(out).then(() => true, () => false);
if (exists && !values.force) fail(`${relative(process.cwd(), out)} exists (it may have hand edits); pass --force to overwrite`);
await writeFile(out, `${formatScenarioJson(variant)}\n`, "utf8");
console.log(`wrote ${relative(process.cwd(), out)} from ${baseId} (seed ${seed}). Edit the distractors and review it before adding a case.`);
