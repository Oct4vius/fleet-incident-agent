import type { MetricName, ScenarioFile } from "./schema.ts";

/** Every service reports at least these, so having them says nothing about the cause. */
export const SERVICE_BASELINE_METRICS: readonly MetricName[] = ["error_rate", "latency_p95"];

/** Lookups that several checks share, built once per scenario. */
interface ScenarioIndex {
  now: number;
  serviceNames: Set<string>;
  robotIds: Set<string>;
  logIds: Set<string>;
  deployIds: Set<string>;
}

/** One cross-reference rule. Returns its problems; an empty list means the rule holds. */
type IntegrityCheck = (s: ScenarioFile, index: ScenarioIndex) => string[];

function indexScenario(s: ScenarioFile): ScenarioIndex {
  return {
    now: Date.parse(s.now),
    serviceNames: new Set(s.services.map((x) => x.name)),
    robotIds: new Set(s.robots.map((x) => x.id)),
    logIds: new Set(s.logs.map((x) => x.id)),
    deployIds: new Set(s.deploys.map((x) => x.id)),
  };
}

const afterNow = (index: ScenarioIndex, label: string, ts: string): string[] =>
  Date.parse(ts) > index.now ? [`${label} is after now (${ts})`] : [];

const isServiceOrRobot = (index: ScenarioIndex, target: string) =>
  index.serviceNames.has(target) || index.robotIds.has(target);

function duplicates(label: string, ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) problems.push(`duplicate ${label} id: ${id}`);
    seen.add(id);
  }
  return problems;
}

const uniqueIds: IntegrityCheck = (s) => [
  ...duplicates("service", s.services.map((x) => x.name)),
  ...duplicates("robot", s.robots.map((x) => x.id)),
  ...duplicates("log", s.logs.map((x) => x.id)),
  ...duplicates("deploy", s.deploys.map((x) => x.id)),
];

const serviceDependenciesExist: IntegrityCheck = (s, index) =>
  s.services.flatMap((svc) =>
    svc.depends_on
      .filter((dep) => !index.serviceNames.has(dep))
      .map((dep) => `service ${svc.name} depends on unknown service ${dep}`),
  );

const alertIsConsistent: IntegrityCheck = (s, index) => [
  ...(isServiceOrRobot(index, s.alert.target) ? [] : [`alert target ${s.alert.target} is not a known service or robot`]),
  ...afterNow(index, "alert.fired_at", s.alert.fired_at),
];

const logsAreConsistent: IntegrityCheck = (s, index) =>
  s.logs.flatMap((log) => [
    ...(index.serviceNames.has(log.service) ? [] : [`log ${log.id} has unknown service ${log.service}`]),
    ...afterNow(index, `log ${log.id}`, log.ts),
  ]);

const deploysAreConsistent: IntegrityCheck = (s, index) =>
  s.deploys.flatMap((d) => [
    ...(index.serviceNames.has(d.service) ? [] : [`deploy ${d.id} has unknown service ${d.service}`]),
    ...afterNow(index, `deploy ${d.id}`, d.ts),
  ]);

const metricsAreConsistent: IntegrityCheck = (s, index) => {
  const problems: string[] = [];
  for (const [target, byMetric] of Object.entries(s.metrics)) {
    if (!isServiceOrRobot(index, target)) problems.push(`metrics target ${target} is not a known service or robot`);
    for (const [metric, series] of Object.entries(byMetric)) {
      let prev = -Infinity;
      for (const p of series.points) {
        const t = Date.parse(p.ts);
        if (t <= prev) problems.push(`metrics ${target}/${metric} points are not strictly increasing at ${p.ts}`);
        prev = t;
        problems.push(...afterNow(index, `metrics ${target}/${metric} point`, p.ts));
      }
    }
  }
  return problems;
};

/** Which metrics exist must not point at the culprit: comparable targets get the same metrics. */
const robotsLookAlike: IntegrityCheck = (s) => {
  const metricSet = (target: string) => Object.keys(s.metrics[target] ?? {}).sort().join(",");
  const firstRobot = s.robots[0];
  const problems: string[] = [];
  for (const robot of s.robots) {
    if (firstRobot && metricSet(robot.id) !== metricSet(firstRobot.id)) {
      problems.push(
        `robot ${robot.id} has metrics [${metricSet(robot.id)}] but ${firstRobot.id} has [${metricSet(firstRobot.id)}]; every robot needs the same set`,
      );
    }
    const lastBattery = s.metrics[robot.id]?.battery?.points.at(-1)?.value;
    if (lastBattery !== undefined && lastBattery !== robot.battery_pct) {
      problems.push(`robot ${robot.id} battery_pct ${robot.battery_pct} differs from its last battery point ${lastBattery}`);
    }
  }
  return problems;
};

const servicesHaveBaselineMetrics: IntegrityCheck = (s) =>
  s.services.flatMap((svc) =>
    SERVICE_BASELINE_METRICS.filter((metric) => !s.metrics[svc.name]?.[metric]).map(
      (metric) => `service ${svc.name} is missing the baseline metric ${metric}`,
    ),
  );

const expectedReferencesExist: IntegrityCheck = (s, index) => {
  const knownIds = new Set([...index.logIds, ...index.deployIds, ...index.robotIds, ...index.serviceNames]);
  const problems = s.expected.key_evidence
    .filter((id) => !knownIds.has(id))
    .map((id) => `expected.key_evidence references unknown id ${id}`);
  const culprit = s.expected.culprit;
  if (culprit) {
    const pool = { deploy: index.deployIds, service: index.serviceNames, robot: index.robotIds }[culprit.kind];
    if (!pool.has(culprit.id)) problems.push(`expected.culprit ${culprit.kind} ${culprit.id} does not exist`);
  }
  return problems;
};

/** Run in this order; problems are reported in it. Add a rule by adding a check here. */
const INTEGRITY_CHECKS: readonly IntegrityCheck[] = [
  uniqueIds,
  serviceDependenciesExist,
  alertIsConsistent,
  logsAreConsistent,
  deploysAreConsistent,
  metricsAreConsistent,
  robotsLookAlike,
  servicesHaveBaselineMetrics,
  expectedReferencesExist,
];

/**
 * Cross-reference checks that a zod schema cannot express on its own:
 * ids are unique, every reference points at something that exists,
 * nothing happens after the scenario's `now`, and which metrics exist
 * does not give the culprit away.
 * Returns a list of problems; an empty list means the scenario is consistent.
 */
export function checkScenarioIntegrity(s: ScenarioFile): string[] {
  const index = indexScenario(s);
  return INTEGRITY_CHECKS.flatMap((check) => check(s, index));
}
