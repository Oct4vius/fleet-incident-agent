import type {
  Alert,
  Deploy,
  LogEntry,
  LogLevel,
  MetricName,
  MetricSeries,
  Robot,
  RobotState,
  Service,
} from "../scenario/schema.ts";

export interface LogQuery {
  service: string;
  /** Inclusive range, UTC ISO timestamps. */
  since: string;
  until: string;
  /** Minimum level: "warn" matches warn and error. null matches every level. */
  minLevel: LogLevel | null;
  /** Case-insensitive substring of the message. null matches everything. */
  contains: string | null;
}

export interface DeployQuery {
  service: string | null;
  /** Inclusive lower bound, UTC ISO timestamp. */
  since: string;
}

export interface RobotQuery {
  zone: string | null;
  state: RobotState | null;
}

/**
 * Everything the tools are allowed to read about the fleet.
 *
 * The tools never touch scenario files directly. In phase 1 this is backed by a
 * scenario fixture; in phase 2 the robot methods move to the Go simulator over HTTP,
 * which is why every method is async even though fixtures are not.
 *
 * Implementations return full matches in a stable order (newest first for
 * time-ordered data). Caps and truncation are the tools' job.
 */
export interface FleetData {
  /** The scenario's clock, UTC ISO timestamp. */
  now(): Promise<string>;
  getIncident(incidentId: string): Promise<Alert | undefined>;
  listServices(): Promise<Service[]>;
  queryLogs(query: LogQuery): Promise<LogEntry[]>;
  getMetricSeries(target: string, metric: MetricName): Promise<MetricSeries | undefined>;
  /** target -> metric names available for it */
  listMetricTargets(): Promise<Record<string, MetricName[]>>;
  listDeploys(query: DeployQuery): Promise<Deploy[]>;
  getRobot(robotId: string): Promise<Robot | undefined>;
  listRobots(query: RobotQuery): Promise<Robot[]>;
  getRunbook(topic: string): Promise<string | undefined>;
  listRunbookTopics(): Promise<string[]>;
}
