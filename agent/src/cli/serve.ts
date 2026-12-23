// Start the HTTP API for the operator console.
// Usage: npm run serve   (PORT, HOST, OLLAMA_HOST, MODEL, INCIDENTS_DIR from the environment)
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RESULTS_DIR } from "../eval/runner.ts";
import { DEFAULT_OLLAMA_HOST, OllamaProvider } from "../llm/ollama-provider.ts";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadAllScenarios } from "../scenario/load.ts";
import { buildApp } from "../server/app.ts";
import { EvalStore } from "../server/evals.ts";
import { INCIDENTS_DIR, IncidentStore, NotFoundError } from "../server/incidents.ts";
import { DEFAULT_MODEL } from "./defaults.ts";

/** Recorded transcripts of real runs, one per scenario: <scenario-id>.json. */
const RECORDINGS_DIR = fileURLToPath(new URL("../../fixtures/recordings/", import.meta.url));

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "127.0.0.1";
const ollamaHost = process.env.OLLAMA_HOST ?? DEFAULT_OLLAMA_HOST;
const model = process.env.MODEL ?? DEFAULT_MODEL;

const scenarios = await loadAllScenarios();
const recordings = async () =>
  new Set((await readdir(RECORDINGS_DIR).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)));

const app = buildApp({
  incidents: new IncidentStore(process.env.INCIDENTS_DIR ?? INCIDENTS_DIR),
  evals: new EvalStore(RESULTS_DIR),
  scenarios: () => Promise.resolve(scenarios),
  recordings,
  providerFor: async (kind, scenarioId) => {
    if (kind === "ollama") return new OllamaProvider({ model, host: ollamaHost });
    if (!(await recordings()).has(scenarioId)) throw new NotFoundError(`No recording for ${scenarioId}; use the local model.`);
    return ScriptedProvider.fromFile(join(RECORDINGS_DIR, `${scenarioId}.json`));
  },
  ollamaStatus: async () => {
    try {
      await new OllamaProvider({ model, host: ollamaHost }).checkReady();
      return { reachable: true, model, detail: null };
    } catch (err) {
      return { reachable: false, model, detail: err instanceof Error ? err.message : String(err) };
    }
  },
  logger: true,
});

await app.listen({ port, host });
