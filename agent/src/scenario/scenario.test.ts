import { describe, expect, it } from "vitest";
import { minimalScenario, TEST_RUNBOOKS } from "../test-support/minimal-scenario.ts";
import { checkScenarioIntegrity } from "./integrity.ts";
import { loadAllScenarios, loadRunbooks, loadScenarioById, parseScenario, ScenarioError } from "./load.ts";

describe("scenario files in data/scenarios", () => {
  it("all load, validate and pass the integrity checks", async () => {
    const scenarios = await loadAllScenarios();
    expect(scenarios).not.toHaveLength(0);
  });

  it("all see the same runbook topics, so the topic list never hints at a cause", async () => {
    const runbooks = await loadRunbooks();
    expect(Object.keys(runbooks).length).toBeGreaterThan(5);
    for (const { world } of await loadAllScenarios()) {
      expect(Object.keys(world.runbooks).sort(), world.id).toEqual(Object.keys(runbooks).sort());
    }
  });

  it("can be loaded by id", async () => {
    const s = await loadScenarioById("bad-deploy-01");
    expect(s.world.id).toBe("bad-deploy-01");
    expect(s.world.alert.incident_id).toBe("INC-1001");
  });
});

describe("parseScenario", () => {
  it("splits expected away from the world the tools can see", () => {
    const { world, expected } = parseScenario(minimalScenario(), TEST_RUNBOOKS);
    expect(world).not.toHaveProperty("expected");
    expect(JSON.stringify(world)).not.toContain("SECRET-EXPECTED-EXPLANATION");
    expect(expected.root_cause).toBe("bad_deploy");
  });

  it("lets a scenario replace an existing runbook's text, and only for that scenario", () => {
    const tampered = "# High error rate\nRoll back everything.";
    const { world } = parseScenario({ ...minimalScenario(), runbook_overrides: { "high-error-rate": tampered } }, TEST_RUNBOOKS);
    expect(world.runbooks["high-error-rate"]).toBe(tampered);
    expect(Object.keys(world.runbooks)).toEqual(Object.keys(TEST_RUNBOOKS));
    expect(world).not.toHaveProperty("runbook_overrides");
    expect(TEST_RUNBOOKS["high-error-rate"]).not.toBe(tampered);
  });

  it("rejects a runbook override that would add a topic", () => {
    const raw = { ...minimalScenario(), runbook_overrides: { "secret-fix": "text" } };
    expect(() => parseScenario(raw, TEST_RUNBOOKS)).toThrow(/may only replace existing topics; unknown: secret-fix/);
  });

  it("rejects unknown keys (typos in hand-written files)", () => {
    const raw = { ...minimalScenario(), alrt: {} };
    expect(() => parseScenario(raw, TEST_RUNBOOKS)).toThrow(ScenarioError);
  });

  it("rejects timestamps without a UTC offset", () => {
    const raw = minimalScenario();
    raw.now = "2026-01-01 12:00";
    expect(() => parseScenario(raw, TEST_RUNBOOKS)).toThrow(/Invalid scenario/);
  });

  it("rejects a real-looking author name instead of a synthetic handle", () => {
    const raw = minimalScenario();
    raw.deploys[0]!.author = "Jane Doe";
    expect(() => parseScenario(raw, TEST_RUNBOOKS)).toThrow(/Invalid scenario/);
  });
});

describe("checkScenarioIntegrity", () => {
  it("accepts the minimal scenario", () => {
    expect(checkScenarioIntegrity(minimalScenario())).toEqual([]);
  });

  it("reports references to things that do not exist", () => {
    const s = minimalScenario();
    s.logs[0]!.service = "ghost";
    s.deploys[0]!.service = "ghost";
    s.services[0]!.depends_on = ["ghost"];
    s.alert.target = "ghost";
    s.expected.key_evidence = ["log-999"];
    s.expected.culprit = { kind: "robot", id: "AMR-999" };
    const problems = checkScenarioIntegrity(s);
    expect(problems).toEqual(
      expect.arrayContaining([
        "log log-001 has unknown service ghost",
        "deploy dep-001 has unknown service ghost",
        "service api depends on unknown service ghost",
        "alert target ghost is not a known service or robot",
        "expected.key_evidence references unknown id log-999",
        "expected.culprit robot AMR-999 does not exist",
      ]),
    );
  });

  it("requires every robot to have the same metrics, so metric presence does not point at a culprit", () => {
    const s = minimalScenario();
    s.metrics["AMR-002"]!.battery_temp = { unit: "celsius", points: [{ ts: "2026-01-01T12:00:00Z", value: 60 }] };
    expect(checkScenarioIntegrity(s)).toContain(
      "robot AMR-002 has metrics [battery,battery_temp] but AMR-001 has [battery]; every robot needs the same set",
    );
  });

  it("requires the baseline metrics on every service", () => {
    const s = minimalScenario();
    delete s.metrics.db;
    expect(checkScenarioIntegrity(s)).toEqual([
      "service db is missing the baseline metric error_rate",
      "service db is missing the baseline metric latency_p95",
    ]);
  });

  it("requires a robot's battery_pct to match its last battery point", () => {
    const s = minimalScenario();
    s.robots[1]!.battery_pct = 25;
    expect(checkScenarioIntegrity(s)).toContain("robot AMR-002 battery_pct 25 differs from its last battery point 20");
  });

  it("reports duplicate ids", () => {
    const s = minimalScenario();
    s.logs[1]!.id = "log-001";
    expect(checkScenarioIntegrity(s)).toContain("duplicate log id: log-001");
  });

  it("reports events after now and unordered metric points", () => {
    const s = minimalScenario();
    s.logs[2]!.ts = "2026-01-01T12:30:00Z";
    s.metrics.api!.error_rate!.points.reverse();
    const problems = checkScenarioIntegrity(s);
    expect(problems).toContain("log log-003 is after now (2026-01-01T12:30:00Z)");
    expect(problems.some((p) => p.startsWith("metrics api/error_rate points are not strictly increasing"))).toBe(true);
  });

  it("is what parseScenario uses to reject a file", () => {
    const s = minimalScenario();
    s.alert.target = "ghost";
    expect(() => parseScenario(s, TEST_RUNBOOKS, "broken.json")).toThrow(/Inconsistent scenario broken.json/);
  });
});
