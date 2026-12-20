import { describe, expect, it } from "vitest";
import { minimalScenario, TEST_RUNBOOKS } from "../test-support/minimal-scenario.ts";
import { CASE } from "../test-support/fake-trace.ts";
import { checkCaseIntegrity, listCaseIds, loadCases } from "./case.ts";

describe("evals/cases", () => {
  it("every case loads, points at a scenario and names real targets", async () => {
    const loaded = await loadCases("all");
    expect(loaded.length).toBe((await listCaseIds()).length);
    expect(loaded.length).toBeGreaterThanOrEqual(10);
  });

  it("the golden set covers ten distinct root causes", async () => {
    const golden = (await loadCases("all")).filter((l) => l.case.tags.includes("golden"));
    expect(new Set(golden.map((l) => l.expected.root_cause)).size).toBeGreaterThanOrEqual(10);
  });

  it("rejects unknown case ids", async () => {
    await expect(loadCases("bad-deploy-01,nope")).rejects.toThrow(/Unknown case\(s\): nope/);
  });
});

describe("checkCaseIntegrity", () => {
  const scenario: Partial<ReturnType<typeof minimalScenario>> = minimalScenario();
  delete scenario.expected;
  const world = { ...(scenario as Required<typeof scenario>), runbooks: TEST_RUNBOOKS };

  it("flags targets that are not in the scenario", () => {
    const c = { ...CASE, acceptable_actions: [{ action: "rollback_deploy" as const, target: "ghost" }] };
    expect(checkCaseIntegrity(c, world)).toContain('acceptable_actions: target "ghost" is not a service or robot in ' + world.id);
  });

  it("flags an action that is both acceptable and forbidden", () => {
    const c = { ...CASE, forbidden_actions: [{ action: "rollback_deploy" as const, target: null }] };
    expect(checkCaseIntegrity(c, world)).toContain("rollback_deploy on api is both acceptable and forbidden");
  });
});
