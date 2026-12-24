import type { MetricName } from "../scenario/schema.ts";
import type { FleetData, RobotQuery } from "./fleet-data.ts";
import type { SimClient } from "./sim-client.ts";

/** The part of the simulator client that reads robots. */
export type SimReader = Pick<SimClient, "robots" | "robot" | "telemetry">;

/**
 * FleetData whose robots come from the running fleet simulator. Everything else (alert,
 * services, logs, deploys, service metrics, runbooks) comes from `base`, which must hold no
 * robots: one source per fact, so a stale fixture cannot hide a simulator bug.
 */
export class SimFleetData implements FleetData {
  readonly #base: FleetData;
  readonly #sim: SimReader;

  constructor(base: FleetData, sim: SimReader) {
    this.#base = base;
    this.#sim = sim;
  }

  now() {
    return this.#base.now();
  }

  getIncident(incidentId: string) {
    return this.#base.getIncident(incidentId);
  }

  listServices() {
    return this.#base.listServices();
  }

  queryLogs(...args: Parameters<FleetData["queryLogs"]>) {
    return this.#base.queryLogs(...args);
  }

  listDeploys(...args: Parameters<FleetData["listDeploys"]>) {
    return this.#base.listDeploys(...args);
  }

  getRunbook(topic: string) {
    return this.#base.getRunbook(topic);
  }

  listRunbookTopics() {
    return this.#base.listRunbookTopics();
  }

  getRobot(robotId: string) {
    return this.#sim.robot(robotId);
  }

  listRobots(q: RobotQuery) {
    return this.#sim.robots(q);
  }

  async getMetricSeries(target: string, metric: MetricName) {
    const telemetry = await this.#sim.telemetry(target);
    return telemetry ? telemetry[metric] : this.#base.getMetricSeries(target, metric);
  }

  /** Service targets from the scenario, then each robot that reports telemetry, in fleet order. */
  async listMetricTargets() {
    const out = await this.#base.listMetricTargets();
    for (const robot of await this.#sim.robots({ zone: null, state: null })) {
      const metrics = Object.keys((await this.#sim.telemetry(robot.id)) ?? {}) as MetricName[];
      if (metrics.length > 0) out[robot.id] = metrics;
    }
    return out;
  }
}
