import { describe, expect, it } from "vitest";
import { callFail, callOk } from "../test-support/tool-context.ts";

const valid = {
  root_cause: "bad_deploy",
  summary: "dep-001 changed the timeout and requests started failing right after.",
  evidence: [
    { tool: "list_recent_deploys", ref: "dep-001", claim: "Deployed 20 minutes before the alert." },
    { tool: "query_logs", ref: "log-003", claim: "Timeouts start after the deploy." },
  ],
  confidence: 0.8,
  recommended_action: { action: "rollback_deploy", target: "api" },
  needs_human: true,
  open_questions: [],
};

describe("submit_diagnosis", () => {
  it("accepts a complete diagnosis", async () => {
    expect(await callOk("submit_diagnosis", valid)).toEqual({ accepted: true });
  });

  it("rejects a root cause outside the enum", async () => {
    const { failure } = await callFail("submit_diagnosis", { ...valid, root_cause: "cosmic_rays" });
    expect(failure).toBe("invalid_arguments");
  });

  it("rejects confidence outside 0..1", async () => {
    const { failure } = await callFail("submit_diagnosis", { ...valid, confidence: 85 });
    expect(failure).toBe("invalid_arguments");
  });

  it("requires at least one evidence item, citing a read tool", async () => {
    expect((await callFail("submit_diagnosis", { ...valid, evidence: [] })).failure).toBe("invalid_arguments");
    const citesProposal = [{ tool: "propose_action", ref: "x", claim: "y" }];
    expect((await callFail("submit_diagnosis", { ...valid, evidence: citesProposal })).failure).toBe(
      "invalid_arguments",
    );
  });

  it("checks that the recommended action fits its target", async () => {
    const { failure, error } = await callFail("submit_diagnosis", {
      ...valid,
      recommended_action: { action: "pause_robot", target: "api" },
    });
    expect(failure).toBe("tool_error");
    expect(error).toMatch(/^recommended_action: pause_robot needs a robot id/);
  });

  it("rejects extra fields", async () => {
    const { failure } = await callFail("submit_diagnosis", { ...valid, severity: "high" });
    expect(failure).toBe("invalid_arguments");
  });
});
