/* eslint-disable @typescript-eslint/require-await -- in-memory implementation of an async interface */
import { LOG_LEVELS, type MetricName, type ScenarioWorld } from "../scenario/schema.ts";
import type { DeployQuery, FleetData, LogQuery, RobotQuery } from "./fleet-data.ts";

const levelRank = (level: (typeof LOG_LEVELS)[number]) => LOG_LEVELS.indexOf(level);
const newestFirst = (a: { ts: string }, b: { ts: string }) => Date.parse(b.ts) - Date.parse(a.ts);

/** FleetData backed by one scenario. Deterministic: same scenario and query, same answer. */
export class FixtureData implements FleetData {
  readonly #world: ScenarioWorld;

  constructor(world: ScenarioWorld) {
    if ("expected" in world) {
      // Defense in depth: the loader already strips this. Tools must never see the answer.
      throw new Error("FixtureData received a scenario that still contains `expected`");
    }
    // Private copy, so nothing a tool does can change the scenario for later calls.
    this.#world = structuredClone(world);
  }

  async now() {
    return this.#world.now;
  }

  async getIncident(incidentId: string) {
    const alert = this.#world.alert;
    return alert.incident_id === incidentId ? structuredClone(alert) : undefined;
  }

  async listServices() {
    return structuredClone(this.#world.services);
  }

  async queryLogs(q: LogQuery) {
    const since = Date.parse(q.since);
    const until = Date.parse(q.until);
    const needle = q.contains?.toLowerCase() ?? null;
    const minRank = q.minLevel === null ? 0 : levelRank(q.minLevel);
    return this.#world.logs
      .filter((log) => {
        const t = Date.parse(log.ts);
        return (
          log.service === q.service &&
          t >= since &&
          t <= until &&
          levelRank(log.level) >= minRank &&
          (needle === null || log.message.toLowerCase().includes(needle))
        );
      })
      .sort(newestFirst)
      .map((log) => structuredClone(log));
  }

  async getMetricSeries(target: string, metric: MetricName) {
    const series = this.#world.metrics[target]?.[metric];
    return series ? structuredClone(series) : undefined;
  }

  async listMetricTargets() {
    const out: Record<string, MetricName[]> = {};
    for (const [target, byMetric] of Object.entries(this.#world.metrics)) {
      out[target] = Object.keys(byMetric) as MetricName[];
    }
    return out;
  }

  async listDeploys(q: DeployQuery) {
    const since = Date.parse(q.since);
    return this.#world.deploys
      .filter((d) => (q.service === null || d.service === q.service) && Date.parse(d.ts) >= since)
      .sort(newestFirst)
      .map((d) => structuredClone(d));
  }

  async getRobot(robotId: string) {
    const robot = this.#world.robots.find((r) => r.id === robotId);
    return robot ? structuredClone(robot) : undefined;
  }

  async listRobots(q: RobotQuery) {
    return this.#world.robots
      .filter((r) => (q.zone === null || r.zone === q.zone) && (q.state === null || r.state === q.state))
      .map((r) => structuredClone(r));
  }

  async getRunbook(topic: string) {
    return Object.hasOwn(this.#world.runbooks, topic) ? this.#world.runbooks[topic] : undefined;
  }

  async listRunbookTopics() {
    return Object.keys(this.#world.runbooks).sort();
  }
}
