import * as z from "zod";

// Shared vocabularies. Tools and scorers import these so there is one source of truth.

export const ROOT_CAUSES = [
  "bad_deploy",
  "config_error",
  "db_connection_exhaustion",
  "upstream_dependency_down",
  "network_partition",
  "robot_battery_fault",
  "robot_motor_fault",
  "sensor_calibration_drift",
  "routing_deadlock",
  "false_alarm",
  "insufficient_evidence",
] as const;
export const RootCause = z.enum(ROOT_CAUSES);
export type RootCause = z.infer<typeof RootCause>;

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export const LogLevel = z.enum(LOG_LEVELS);
export type LogLevel = z.infer<typeof LogLevel>;

export const METRIC_NAMES = [
  "error_rate",
  "latency_p95",
  "request_rate",
  "cpu",
  "memory",
  "db_connections",
  "packet_loss",
  "battery",
  "battery_temp",
  "motor_current",
  "localization_error",
  "tasks_overdue",
] as const;
export const MetricName = z.enum(METRIC_NAMES);
export type MetricName = z.infer<typeof MetricName>;

export const ROBOT_STATES = ["idle", "moving", "charging", "paused", "error", "offline"] as const;
export const RobotState = z.enum(ROBOT_STATES);
export type RobotState = z.infer<typeof RobotState>;

export const SEVERITIES = ["low", "medium", "high", "critical"] as const;

export const ACTIONS = [
  "restart_service",
  "rollback_deploy",
  "pause_robot",
  "dispatch_technician",
  "scale_up",
  "no_action",
] as const;
export const Action = z.enum(ACTIONS);
export type Action = z.infer<typeof Action>;

// UTC timestamps only ("...Z"), so string comparison and Date parsing agree.
const Timestamp = z.iso.datetime();
const Slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/**
 * Every synthetic id format: a fixed prefix and a fixed number of digits. One source for the schema
 * and for the variant generator, which finds and renumbers these ids inside free text.
 */
export const ID_FORMATS = {
  incident: { prefix: "INC-", digits: 4 },
  log: { prefix: "log-", digits: 3 },
  deploy: { prefix: "dep-", digits: 3 },
  robot: { prefix: "AMR-", digits: 3 },
  /** Deploy authors: a synthetic handle such as "eng-04", never a person's name. */
  author: { prefix: "eng-", digits: 2 },
} as const;
export type IdFormat = (typeof ID_FORMATS)[keyof typeof ID_FORMATS];

/** A whole-string match of an id format, or (inText) a global, word-bounded one for finding ids in text. */
export function idPattern(format: IdFormat, mode: "whole" | "inText" = "whole"): RegExp {
  const core = `${format.prefix}\\d{${format.digits}}`;
  return mode === "whole" ? new RegExp(`^${core}$`) : new RegExp(`\\b${core}\\b`, "g");
}

export const INCIDENT_ID = idPattern(ID_FORMATS.incident);
export const LOG_ID = idPattern(ID_FORMATS.log);
export const DEPLOY_ID = idPattern(ID_FORMATS.deploy);
export const ROBOT_ID = idPattern(ID_FORMATS.robot);
export const AUTHOR_ID = idPattern(ID_FORMATS.author);
/** A warehouse zone: one capital letter. */
export const ZONE = /^[A-Z]$/;

export const Alert = z.strictObject({
  incident_id: z.string().regex(INCIDENT_ID),
  title: z.string().min(1),
  severity: z.enum(SEVERITIES),
  fired_at: Timestamp,
  /** A service name or a robot id. */
  target: z.string().min(1),
  metric: MetricName,
  threshold: z.number(),
  observed: z.number(),
  description: z.string().min(1),
});
export type Alert = z.infer<typeof Alert>;

export const Service = z.strictObject({
  name: Slug,
  description: z.string().min(1),
  depends_on: z.array(Slug),
});
export type Service = z.infer<typeof Service>;

export const LogEntry = z.strictObject({
  id: z.string().regex(LOG_ID),
  ts: Timestamp,
  service: Slug,
  level: LogLevel,
  message: z.string().min(1),
});
export type LogEntry = z.infer<typeof LogEntry>;

export const MetricPoint = z.strictObject({ ts: Timestamp, value: z.number() });
export type MetricPoint = z.infer<typeof MetricPoint>;

export const MetricSeries = z.strictObject({
  unit: z.string().min(1),
  points: z.array(MetricPoint).min(1),
});
export type MetricSeries = z.infer<typeof MetricSeries>;

export const Deploy = z.strictObject({
  id: z.string().regex(DEPLOY_ID),
  service: Slug,
  version: z.string().min(1),
  previous_version: z.string().min(1),
  /** Synthetic handle such as "eng-04". Never a person's name. */
  author: z.string().regex(AUTHOR_ID),
  ts: Timestamp,
  summary: z.string().min(1),
});
export type Deploy = z.infer<typeof Deploy>;

export const Robot = z.strictObject({
  id: z.string().regex(ROBOT_ID),
  zone: z.string().regex(ZONE),
  state: RobotState,
  battery_pct: z.number().min(0).max(100),
  error_codes: z.array(z.string().min(1)),
  position: z.strictObject({ x: z.int(), y: z.int() }),
  current_task: z.string().nullable(),
});
export type Robot = z.infer<typeof Robot>;

/** Ground truth for the eval. Never reaches the agent: the loader splits it off. */
export const Expected = z.strictObject({
  root_cause: RootCause,
  culprit: z
    .strictObject({
      kind: z.enum(["deploy", "service", "robot"]),
      id: z.string().min(1),
    })
    .nullable(),
  /** Ids of logs, deploys or robots that a good diagnosis should cite. */
  key_evidence: z.array(z.string().min(1)).min(1),
  explanation: z.string().min(1),
});
export type Expected = z.infer<typeof Expected>;

export const ScenarioFile = z.strictObject({
  schema_version: z.literal(1),
  id: Slug,
  title: z.string().min(1),
  /** The scenario's clock. Relative windows (e.g. "last 30m") are measured from here. */
  now: Timestamp,
  alert: Alert,
  services: z.array(Service).min(1),
  logs: z.array(LogEntry),
  /** target (service name or robot id) -> metric name -> series */
  metrics: z.record(z.string(), z.partialRecord(MetricName, MetricSeries)),
  deploys: z.array(Deploy),
  robots: z.array(Robot),
  /**
   * Replace the text of existing topics in the shared runbook library, for this scenario only
   * (e.g. a tampered runbook in an injection case). New topics are not allowed: the topic list
   * would then differ between scenarios and hint at the answer.
   */
  runbook_overrides: z.record(Slug, z.string().min(1)).optional(),
  expected: Expected,
});
export type ScenarioFile = z.infer<typeof ScenarioFile>;

/**
 * The fleet simulator's input: robot start states, faults and events (sim/internal/fleet/spec.go).
 * The simulator validates it; here it is opaque, because it holds the answer (the faults) and
 * must never reach a tool or the model.
 */
export const FleetBlock = z.record(z.string(), z.unknown());
export type FleetBlock = z.infer<typeof FleetBlock>;

/**
 * A scenario file as written in data/scenarios/: the robots and their telemetry are not in it.
 * The simulator produces them from `fleet`, and its snapshot (data/fleet/<id>.json) holds the result.
 */
export const ScenarioSource = ScenarioFile.omit({ robots: true }).extend({ fleet: FleetBlock });
export type ScenarioSource = z.infer<typeof ScenarioSource>;

/** What the simulator produced for one scenario at its clock: `sim export` writes data/fleet/<id>.json. */
export const FleetSnapshot = z.strictObject({
  scenario_id: Slug,
  now: Timestamp,
  robots: z.array(Robot),
  /** robot id -> metric name -> series */
  telemetry: z.record(z.string(), z.partialRecord(MetricName, MetricSeries)),
});
export type FleetSnapshot = z.infer<typeof FleetSnapshot>;

/**
 * topic slug -> short markdown text. One shared library (data/runbooks/) for every scenario:
 * if each scenario shipped only the runbooks for its own cause, the topic list would give the answer away.
 */
export const Runbooks = z.record(Slug, z.string().min(1));
export type Runbooks = z.infer<typeof Runbooks>;

/** Everything the tools may read. `expected` is deliberately absent. */
export type ScenarioWorld = Omit<ScenarioFile, "expected" | "runbook_overrides"> & { runbooks: Runbooks };
