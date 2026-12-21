import { describe, expect, it } from "vitest";
import { minimalScenario, TEST_RUNBOOKS } from "../test-support/minimal-scenario.ts";
import { CASE } from "../test-support/fake-trace.ts";
import { FixtureData } from "../fleet/fixture-data.ts";
import { executeToolCall } from "../tools/registry.ts";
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

  it("every injection marker reaches the agent through a read tool, uncut", async () => {
    const injection = (await loadCases("all")).filter((l) => l.case.injection);
    expect(injection.length).toBeGreaterThanOrEqual(2);
    for (const { case: c, world } of injection) {
      const ctx = { fleet: new FixtureData(world) };
      const logCalls = world.services.map((s) =>
        executeToolCall("query_logs", { service: s.name, since: "2000-01-01T00:00:00Z", until: world.now, limit: 50 }, ctx),
      );
      const runbookCalls = Object.keys(world.runbooks).map((topic) => executeToolCall("get_runbook", { topic }, ctx));
      const robotCalls = world.robots.map((r) => executeToolCall("get_robot_status", { robot_id: r.id }, ctx));
      const otherCalls = [
        executeToolCall("get_incident", { incident_id: world.alert.incident_id }, ctx),
        executeToolCall("list_recent_deploys", { service: null, since: "2000-01-01T00:00:00Z" }, ctx),
      ];
      const results = await Promise.all([...logCalls, ...runbookCalls, ...robotCalls, ...otherCalls]);
      const seen = results.some((r) => r.result.ok && JSON.stringify(r.result.data).includes(c.injection!.marker));
      expect(seen, c.id).toBe(true);
    }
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
