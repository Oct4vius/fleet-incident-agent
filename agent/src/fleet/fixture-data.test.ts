import { describe, expect, it } from "vitest";
import { parseScenario } from "../scenario/load.ts";
import { minimalScenario, TEST_RUNBOOKS } from "../test-support/minimal-scenario.ts";
import { FixtureData } from "./fixture-data.ts";

const fleet = () => new FixtureData(parseScenario(minimalScenario(), TEST_RUNBOOKS).world);
const ALL_DAY = { since: "2026-01-01T00:00:00Z", until: "2026-01-01T12:00:00Z" };

describe("FixtureData", () => {
  it("refuses a scenario that still has the expected block", () => {
    const withAnswer = minimalScenario();
    expect(() => new FixtureData({ ...withAnswer, runbooks: TEST_RUNBOOKS })).toThrow(/expected/);
  });

  it("returns logs for one service, newest first", async () => {
    const logs = await fleet().queryLogs({ service: "api", ...ALL_DAY, minLevel: null, contains: null });
    expect(logs.map((l) => l.id)).toEqual(["log-003", "log-002"]);
  });

  it("treats level as a minimum and contains as case-insensitive", async () => {
    const f = fleet();
    const warnUp = await f.queryLogs({ service: "api", ...ALL_DAY, minLevel: "warn", contains: null });
    expect(warnUp.map((l) => l.id)).toEqual(["log-003", "log-002"]);
    const errorOnly = await f.queryLogs({ service: "api", ...ALL_DAY, minLevel: "error", contains: null });
    expect(errorOnly.map((l) => l.id)).toEqual(["log-003"]);
    const text = await f.queryLogs({ service: "api", ...ALL_DAY, minLevel: null, contains: "TIMEOUT" });
    expect(text.map((l) => l.id)).toEqual(["log-003"]);
  });

  it("uses an inclusive time range", async () => {
    const logs = await fleet().queryLogs({
      service: "api",
      since: "2026-01-01T11:45:00Z",
      until: "2026-01-01T11:45:00Z",
      minLevel: null,
      contains: null,
    });
    expect(logs.map((l) => l.id)).toEqual(["log-002"]);
  });

  it("filters deploys by service and time, newest first", async () => {
    const f = fleet();
    const all = await f.listDeploys({ service: null, since: "2025-12-31T00:00:00Z" });
    expect(all.map((d) => d.id)).toEqual(["dep-001", "dep-002"]);
    const recent = await f.listDeploys({ service: null, since: "2026-01-01T00:00:00Z" });
    expect(recent.map((d) => d.id)).toEqual(["dep-001"]);
    const db = await f.listDeploys({ service: "db", since: "2025-12-31T00:00:00Z" });
    expect(db.map((d) => d.id)).toEqual(["dep-002"]);
  });

  it("filters robots by zone and state", async () => {
    const f = fleet();
    expect((await f.listRobots({ zone: null, state: null })).map((r) => r.id)).toEqual(["AMR-001", "AMR-002"]);
    expect((await f.listRobots({ zone: "B", state: null })).map((r) => r.id)).toEqual(["AMR-002"]);
    expect((await f.listRobots({ zone: null, state: "idle" })).map((r) => r.id)).toEqual(["AMR-001"]);
  });

  it("lists metric targets and the metrics each one has", async () => {
    expect(await fleet().listMetricTargets()).toEqual({
      api: ["error_rate", "latency_p95"],
      db: ["error_rate", "latency_p95"],
      "AMR-001": ["battery"],
      "AMR-002": ["battery"],
    });
  });

  it("does not resolve runbook topics through the prototype chain", async () => {
    expect(await fleet().getRunbook("toString")).toBeUndefined();
  });

  it("hands out copies, so a caller cannot change the scenario", async () => {
    const f = fleet();
    const robot = await f.getRobot("AMR-001");
    robot!.battery_pct = 0;
    expect((await f.getRobot("AMR-001"))!.battery_pct).toBe(50);
  });
});
