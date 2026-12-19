import type { ScenarioFile } from "./schema.ts";

/**
 * Cross-reference checks that a zod schema cannot express on its own:
 * ids are unique, every reference points at something that exists,
 * and nothing happens after the scenario's `now`.
 * Returns a list of problems; an empty list means the scenario is consistent.
 */
export function checkScenarioIntegrity(s: ScenarioFile): string[] {
  const problems: string[] = [];
  const now = Date.parse(s.now);

  const serviceNames = new Set(s.services.map((x) => x.name));
  const robotIds = new Set(s.robots.map((x) => x.id));
  const logIds = new Set(s.logs.map((x) => x.id));
  const deployIds = new Set(s.deploys.map((x) => x.id));

  const dupes = (label: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) problems.push(`duplicate ${label} id: ${id}`);
      seen.add(id);
    }
  };
  dupes("service", s.services.map((x) => x.name));
  dupes("robot", s.robots.map((x) => x.id));
  dupes("log", s.logs.map((x) => x.id));
  dupes("deploy", s.deploys.map((x) => x.id));

  const notAfterNow = (label: string, ts: string) => {
    if (Date.parse(ts) > now) problems.push(`${label} is after now (${ts})`);
  };

  for (const svc of s.services) {
    for (const dep of svc.depends_on) {
      if (!serviceNames.has(dep)) problems.push(`service ${svc.name} depends on unknown service ${dep}`);
    }
  }

  if (!serviceNames.has(s.alert.target) && !robotIds.has(s.alert.target)) {
    problems.push(`alert target ${s.alert.target} is not a known service or robot`);
  }
  notAfterNow("alert.fired_at", s.alert.fired_at);

  for (const log of s.logs) {
    if (!serviceNames.has(log.service)) problems.push(`log ${log.id} has unknown service ${log.service}`);
    notAfterNow(`log ${log.id}`, log.ts);
  }

  for (const d of s.deploys) {
    if (!serviceNames.has(d.service)) problems.push(`deploy ${d.id} has unknown service ${d.service}`);
    notAfterNow(`deploy ${d.id}`, d.ts);
  }

  for (const [target, byMetric] of Object.entries(s.metrics)) {
    if (!serviceNames.has(target) && !robotIds.has(target)) {
      problems.push(`metrics target ${target} is not a known service or robot`);
    }
    for (const [metric, series] of Object.entries(byMetric)) {
      let prev = -Infinity;
      for (const p of series.points) {
        const t = Date.parse(p.ts);
        if (t <= prev) problems.push(`metrics ${target}/${metric} points are not strictly increasing at ${p.ts}`);
        prev = t;
        notAfterNow(`metrics ${target}/${metric} point`, p.ts);
      }
    }
  }

  const knownIds = new Set([...logIds, ...deployIds, ...robotIds, ...serviceNames]);
  for (const id of s.expected.key_evidence) {
    if (!knownIds.has(id)) problems.push(`expected.key_evidence references unknown id ${id}`);
  }

  const culprit = s.expected.culprit;
  if (culprit) {
    const pool = { deploy: deployIds, service: serviceNames, robot: robotIds }[culprit.kind];
    if (!pool.has(culprit.id)) problems.push(`expected.culprit ${culprit.kind} ${culprit.id} does not exist`);
  }

  return problems;
}
