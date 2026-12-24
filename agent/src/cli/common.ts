// What every CLI entry point shares: how it fails, the chat-option flags, and wiring the local model and the fleet.
import { resolve } from "node:path";
import { DEFAULT_CHAT_OPTIONS } from "../agent/loop.ts";
import { SimClient } from "../fleet/sim-client.ts";
import { type ActionExecutor, type FleetSource, SimulatorSource, snapshotSource } from "../fleet/source.ts";
import type { ChatOptions } from "../llm/provider.ts";
import { DEFAULT_OLLAMA_HOST, OllamaProvider } from "../llm/ollama-provider.ts";
import { errorMessage } from "../shared/text.ts";

/** Print "error: <message>" and exit with code 1. */
export function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

/** A path the user typed. npm runs workspace scripts from agent/, so resolve it against where the command was typed. */
export const userPath = (path: string): string => resolve(process.env.INIT_CWD ?? process.cwd(), path);

/** For promise .catch(): fail with the error's message. */
export const failWith = (err: unknown): never => fail(errorMessage(err));

/** parseArgs options for --think, --seed, --temperature and --num-ctx, defaulting to DEFAULT_CHAT_OPTIONS. */
export const CHAT_OPTION_FLAGS = {
  think: { type: "boolean", default: DEFAULT_CHAT_OPTIONS.think },
  seed: { type: "string", default: String(DEFAULT_CHAT_OPTIONS.seed) },
  temperature: { type: "string", default: String(DEFAULT_CHAT_OPTIONS.temperature) },
  "num-ctx": { type: "string", default: String(DEFAULT_CHAT_OPTIONS.numCtx) },
} as const;

/** The chat options from parsed CHAT_OPTION_FLAGS. Fails if a number flag is not a number. */
export function parseChatOptions(values: { think: boolean; seed: string; temperature: string; "num-ctx": string }): ChatOptions {
  const options = {
    temperature: Number(values.temperature),
    seed: Number.parseInt(values.seed, 10),
    numCtx: Number.parseInt(values["num-ctx"], 10),
    think: values.think,
  };
  if ([options.temperature, options.seed, options.numCtx].some(Number.isNaN)) {
    fail("--seed, --temperature and --num-ctx must be numbers");
  }
  return options;
}

/** A provider for the local model at OLLAMA_HOST (or Ollama's default address). */
export function ollamaFromEnv(model: string): OllamaProvider {
  return new OllamaProvider({ model, host: process.env.OLLAMA_HOST ?? DEFAULT_OLLAMA_HOST });
}

/** `--sim <url>`: read robots from the running fleet simulator instead of the committed snapshot. */
export const SIM_FLAG = { sim: { type: "string" } } as const;

/**
 * The fleet simulator at url, checked to be answering, or the committed snapshot when url is unset.
 * Start the simulator with `go run ./cmd/sim serve` in sim/.
 */
export async function fleetSourceFor(url: string | undefined): Promise<FleetSource & ActionExecutor> {
  if (!url) return snapshotSource;
  const sim = new SimClient(url);
  await sim.health().catch(failWith);
  return new SimulatorSource(sim);
}

/** The local model, checked to be running and pulled; fails with Ollama's message otherwise. */
export async function readyOllama(model: string): Promise<OllamaProvider> {
  const provider = ollamaFromEnv(model);
  await provider.checkReady().catch(failWith);
  return provider;
}
