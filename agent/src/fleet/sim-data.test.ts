import { describe, expect, it } from "vitest";
import { loadAllScenarios, loadScenarioById } from "../scenario/load.ts";
import { fleetView } from "../test-support/fleet-view.ts";
import { FixtureData } from "./fixture-data.ts";
import type { RobotTelemetry } from "./sim-client.ts";
import { SimFleetData, type SimReader } from "./sim-data.ts";
import { withoutRobots } from "./source.ts";

/** A simulator that answers from a FixtureData of the full world, the way the Go API does. */
function fakeSim(full: FixtureData): SimReader {
  return {
    robots: (q) => full.listRobots(q),
    robot: (id) => full.getRobot(id),
    async telemetry(id) {
      if (!(await full.getRobot(id))) return undefined;
      const out: RobotTelemetry = {};
      for (const metric of (await full.listMetricTargets())[id] ?? []) out[metric] = await full.getMetricSeries(id, metric);
      return out;
    },
  };
}

describe("SimFleetData", () => {
  it("answers every robot and metric query like FixtureData, for every scenario", async () => {
    for (const { world } of await loadAllScenarios()) {
      const full = new FixtureData(world);
      const sim = new SimFleetData(new FixtureData(withoutRobots(world)), fakeSim(full));
      expect(await fleetView(sim, world), world.id).toBe(await fleetView(full, world));
    }
  });

  it("does not fall back to robot data in the base", async () => {
    const { world } = await loadScenarioById("battery-fault-01");
    const empty: SimReader = { robots: () => Promise.resolve([]), robot: () => Promise.resolve(undefined), telemetry: () => Promise.resolve(undefined) };
    const sim = new SimFleetData(new FixtureData(withoutRobots(world)), empty);
    expect(await sim.listRobots({ zone: null, state: null })).toEqual([]);
    expect(Object.keys(await sim.listMetricTargets()).some((t) => t.startsWith("AMR-"))).toBe(false);
  });
});
