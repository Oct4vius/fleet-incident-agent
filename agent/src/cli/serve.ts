// Start the HTTP API for the operator console.
// Usage: npm run serve   (PORT, HOST, OLLAMA_HOST, MODEL, INCIDENTS_DIR, SIM_URL from the environment)
// With SIM_URL set, runs read robots from the fleet simulator there and approved pauses run in it.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { RESULTS_DIR } from "../eval/result-files.ts";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadAllScenarios } from "../scenario/load.ts";
import { buildApp } from "../server/app.ts";
import { NotFoundError } from "../server/errors.ts";
import { EvalStore } from "../server/evals.ts";
import { INCIDENTS_DIR, IncidentStore } from "../server/incidents.ts";
import { errorMessage } from "../shared/text.ts";
import { fleetSourceFor, ollamaFromEnv } from "./common.ts";
import { DEFAULT_MODEL } from "./defaults.ts";
import { RECORDINGS_DIR } from "./paths.ts";


const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "127.0.0.1";
const model = process.env.MODEL ?? DEFAULT_MODEL;

const scenarios = await loadAllScenarios();
const fleet = await fleetSourceFor(process.env.SIM_URL);
const byId = new Map(scenarios.map((s) => [s.world.id, s]));
const recordings = async () =>
  new Set((await readdir(RECORDINGS_DIR).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)));

const app = buildApp({
  incidents: new IncidentStore(process.env.INCIDENTS_DIR ?? INCIDENTS_DIR, {
    fleet,
    scenarioById: (id) => {
      const scenario = byId.get(id);
      return scenario ? Promise.resolve(scenario) : Promise.reject(new NotFoundError(`No scenario ${id}`));
    },
  }),
  evals: new EvalStore(RESULTS_DIR),
  scenarios: () => Promise.resolve(scenarios),
  recordings,
  providerFor: async (kind, scenarioId) => {
    if (kind === "ollama") return ollamaFromEnv(model);
    if (!(await recordings()).has(scenarioId)) throw new NotFoundError(`No recording for ${scenarioId}; use the local model.`);
    return ScriptedProvider.fromFile(join(RECORDINGS_DIR, `${scenarioId}.json`));
  },
  ollamaStatus: async () => {
    try {
      await ollamaFromEnv(model).checkReady();
      return { reachable: true, model, detail: null };
    } catch (err) {
      return { reachable: false, model, detail: errorMessage(err) };
    }
  },
  fleet: fleet.kind,
  logger: true,
});

await app.listen({ port, host });
