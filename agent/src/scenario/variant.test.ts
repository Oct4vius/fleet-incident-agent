import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatScenarioJson } from "./format.ts";
import { checkScenarioIntegrity } from "./integrity.ts";
import { assembleScenario, FLEET_DIR, SCENARIOS_DIR } from "./load.ts";
import { FleetSnapshot, ScenarioFile, ScenarioSource } from "./schema.ts";
import { makeVariant } from "./variant.ts";

const readJson = async (dir: string, id: string): Promise<unknown> =>
  JSON.parse(await readFile(join(dir, `${id}.json`), "utf8"));
const source = async () => ScenarioSource.parse(await readJson(SCENARIOS_DIR, "battery-fault-01"));
/** The scenario as the tools see it: file and fleet snapshot joined. */
const base = async () =>
  assembleScenario(await source(), FleetSnapshot.parse(await readJson(FLEET_DIR, "battery-fault-01"))).scenario;
const spec = { id: "battery-fault-99", title: "variant", incidentId: "INC-9999", seed: 7 };

describe("makeVariant", () => {
  it("is deterministic for a seed and different across seeds", async () => {
    const b = await base();
    expect(makeVariant(b, spec)).toEqual(makeVariant(b, spec));
    expect(makeVariant(b, spec)).not.toEqual(makeVariant(b, { ...spec, seed: 8 }));
  });

  it("produces a valid scenario with the same story under new ids and dates", async () => {
    const b = await base();
    const v = makeVariant(b, spec);
    expect(ScenarioFile.safeParse(v).success).toBe(true);
    expect(checkScenarioIntegrity(v)).toEqual([]);
    expect(v.alert.incident_id).toBe("INC-9999");
    expect(v.expected.root_cause).toBe(b.expected.root_cause);
    expect(v.logs.map((l) => l.ts.slice(11))).toEqual(b.logs.map((l) => l.ts.slice(11)));
    expect(v.now.slice(0, 10)).not.toBe(b.now.slice(0, 10));
    const oldRobots = b.robots.map((r) => r.id);
    expect(v.robots.map((r) => r.id).some((id) => oldRobots.includes(id))).toBe(false);
  });

  it("renames ids everywhere they appear, messages and ground truth included", async () => {
    const b = await base();
    const v = makeVariant(b, spec);
    const culprit = v.expected.culprit?.id ?? "";
    expect(v.robots.map((r) => r.id)).toContain(culprit);
    expect(v.alert.target).toBe(culprit);
    expect(v.logs.some((l) => l.message.includes(culprit))).toBe(true);
    expect(JSON.stringify(v)).not.toMatch(new RegExp(b.expected.culprit?.id ?? "x"));
  });

  it("renames robots inside the fleet block of a scenario file, so the simulator gets the new ids", async () => {
    const s = await source();
    const v = makeVariant(s, spec);
    expect(ScenarioSource.safeParse(v).success).toBe(true);
    const culprit = v.expected.culprit?.id ?? "";
    expect(JSON.stringify(v.fleet)).toContain(culprit);
    expect(JSON.stringify(v.fleet)).not.toContain(s.expected.culprit?.id ?? "x");
    expect(JSON.stringify(v.fleet)).toContain(v.now.slice(0, 10));
  });
});

describe("formatScenarioJson", () => {
  it("matches the layout of every committed scenario file", async () => {
    for (const f of (await readdir(SCENARIOS_DIR)).filter((x) => x.endsWith(".json"))) {
      const raw = await readFile(join(SCENARIOS_DIR, f), "utf8");
      expect(`${formatScenarioJson(JSON.parse(raw))}\n`, f).toBe(raw);
    }
  });
});
