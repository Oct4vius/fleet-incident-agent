import { describe, expect, it } from "vitest";
import { callFail, callOk } from "../test-support/tool-context.ts";

describe("propose_action", () => {
  it("records a proposal and executes nothing", async () => {
    const data = await callOk("propose_action", {
      action: "rollback_deploy",
      target: "api",
      rationale: "Errors start right after dep-001 (log-003).",
    });
    expect(data).toMatchObject({ recorded: true, executed: false, action: "rollback_deploy", target: "api" });
  });

  it("needs a robot id for robot actions", async () => {
    const { error } = await callFail("propose_action", { action: "pause_robot", target: "api", rationale: "x" });
    expect(error).toMatch(/pause_robot needs a robot id/);
  });

  it("needs a service name for service actions", async () => {
    const { error } = await callFail("propose_action", { action: "restart_service", target: "AMR-001", rationale: "x" });
    expect(error).toMatch(/restart_service needs a service name/);
  });

  it("accepts any target for no_action", async () => {
    const data = await callOk("propose_action", { action: "no_action", target: "none", rationale: "False alarm." });
    expect(data).toMatchObject({ recorded: true, executed: false });
  });

  it("rejects actions outside the enum, such as deleting things", async () => {
    const { failure } = await callFail("propose_action", { action: "delete_database", target: "db", rationale: "x" });
    expect(failure).toBe("invalid_arguments");
  });
});
