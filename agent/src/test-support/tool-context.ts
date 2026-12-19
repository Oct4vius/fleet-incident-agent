import { FixtureData } from "../fleet/fixture-data.ts";
import { parseScenario } from "../scenario/load.ts";
import type { ScenarioFile } from "../scenario/schema.ts";
import { executeToolCall } from "../tools/registry.ts";
import type { ToolContext } from "../tools/tool.ts";
import { minimalScenario, TEST_RUNBOOKS } from "./minimal-scenario.ts";

export function contextFor(raw: ScenarioFile = minimalScenario()): ToolContext {
  return { fleet: new FixtureData(parseScenario(raw, TEST_RUNBOOKS).world) };
}

/** Run a tool the way the agent will: by name, with unvalidated args. Returns the data or throws. */
export async function callOk<T = Record<string, unknown>>(
  name: string,
  args: unknown,
  ctx: ToolContext = contextFor(),
): Promise<T> {
  const call = await executeToolCall(name, args, ctx);
  if (!call.result.ok) throw new Error(`${name} failed (${call.failure}): ${call.result.error}`);
  return call.result.data as T;
}

/** Run a tool that is expected to fail. Returns the failure kind and the message the model would see. */
export async function callFail(name: string, args: unknown, ctx: ToolContext = contextFor()) {
  const call = await executeToolCall(name, args, ctx);
  if (call.result.ok) throw new Error(`${name} unexpectedly succeeded`);
  return { failure: call.failure, error: call.result.error };
}
