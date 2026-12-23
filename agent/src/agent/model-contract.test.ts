import { describe, expect, it } from "vitest";
import { loadAllScenarios } from "../scenario/load.ts";
import { TOOLS, toModelTools } from "../tools/registry.ts";
import { alertMessage, NO_TOOL_CALL_REMINDER, PROMPT_VERSION, systemPrompt } from "./prompt.ts";
import { DEFAULT_LIMITS } from "./loop.ts";

/**
 * Everything the model reads, pinned to a file. Eval results are only comparable while this stays
 * the same, so a refactor must leave it untouched. A deliberate change (a measured iteration) bumps
 * PROMPT_VERSION and updates the snapshot with `npx vitest run -u` in the same commit.
 */
describe("what the model reads", () => {
  it("matches the pinned snapshot", async () => {
    const alerts = (await loadAllScenarios()).map(({ world }) => alertMessage(world.alert));
    const contract = {
      prompt_version: PROMPT_VERSION,
      system_prompt: systemPrompt(DEFAULT_LIMITS.maxTurns),
      no_tool_call_reminder: NO_TOOL_CALL_REMINDER,
      tools: toModelTools(TOOLS),
      alert_messages: alerts,
    };
    await expect(`${JSON.stringify(contract, null, 2)}\n`).toMatchFileSnapshot("./__snapshots__/model-contract.json");
  });
});
