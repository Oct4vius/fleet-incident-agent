import { describe, expect, it } from "vitest";
import { callFail, callOk } from "../test-support/tool-context.ts";

describe("get_runbook", () => {
  it("returns the runbook text", async () => {
    const data = await callOk("get_runbook", { topic: "high-error-rate" });
    expect(data).toEqual({ topic: "high-error-rate", text: "# High error rate\nCheck deploys." });
  });

  it("lists the topics for an unknown one", async () => {
    const { error } = await callFail("get_runbook", { topic: "restart" });
    expect(error).toBe('Unknown runbook topic "restart". Topics: high-error-rate.');
  });
});
