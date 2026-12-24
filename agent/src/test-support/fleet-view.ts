import type { FleetData } from "../fleet/fleet-data.ts";
import { ROBOT_STATES, type ScenarioWorld } from "../scenario/schema.ts";

/**
 * Everything a FleetData answers about a world's robots and metrics, as JSON text so key order
 * counts too (the model reads that order). Two implementations that agree here are
 * interchangeable for the tools.
 */
export async function fleetView(fleet: FleetData, world: ScenarioWorld): Promise<string> {
  const targets = await fleet.listMetricTargets();
  const series: Record<string, unknown> = {};
  for (const [target, metrics] of Object.entries(targets)) {
    for (const metric of metrics) series[`${target}/${metric}`] = await fleet.getMetricSeries(target, metric);
  }
  const zones = [...new Set(world.robots.map((r) => r.zone))];
  const robotsBy: Record<string, unknown> = {};
  for (const zone of [null, ...zones]) {
    for (const state of [null, ...ROBOT_STATES]) {
      robotsBy[`${zone}/${state}`] = await fleet.listRobots({ zone, state });
    }
  }
  const robots: Record<string, unknown> = {};
  for (const r of world.robots) robots[r.id] = await fleet.getRobot(r.id);
  return JSON.stringify({ targets, series, robotsBy, robots, missing: await fleet.getRobot("AMR-999") });
}
