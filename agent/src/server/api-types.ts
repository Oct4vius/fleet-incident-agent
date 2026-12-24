// Shapes the HTTP API returns. The web console imports these as types only.
import type { Trace, TraceStep } from "../agent/trace.ts";
import type { Comparison } from "../eval/compare.ts";
import type { EvalResult, Summary } from "../eval/result.ts";
import type { FleetSource } from "../fleet/source.ts";
import type { RunStats } from "../eval/run-stats.ts";
import type { Alert } from "../scenario/schema.ts";

export type ProviderKind = "ollama" | "recorded";

export interface ScenarioSummary {
  id: string;
  /** Only the alert: the scenario title names the cause, and the operator should not see it. */
  alert: Alert;
  /** A recorded transcript exists, so the scenario can be replayed without a model. */
  has_recording: boolean;
}

export interface HealthResponse {
  ok: true;
  ollama: { reachable: boolean; model: string; detail: string | null };
  /** Where incident runs read robots from, and where approved actions run. */
  fleet: FleetSource["kind"];
}

export type IncidentStatus = Trace["status"] | "running";

export interface Decision {
  decision: "approved" | "rejected";
  note: string | null;
  decided_at: string;
  /** Single local user, no auth (brief, section 8). */
  decided_by: "local-operator";
  /** True when the approved action ran in the fleet simulator. Nothing else is ever acted on. */
  executed: boolean;
  /** What happened when it was approved; null when rejected. */
  execution: string | null;
}

export interface IncidentSummary {
  run_id: string;
  scenario_id: string;
  incident_id: string;
  alert_title: string;
  severity: Alert["severity"];
  provider: ProviderKind;
  model: string;
  status: IncidentStatus;
  started_at: string;
  root_cause: string | null;
  confidence: number | null;
  decision: Decision["decision"] | null;
}

export interface IncidentDetail {
  summary: IncidentSummary;
  alert: Alert;
  /** null while the run is still going; steps holds the progress so far. */
  trace: Trace | null;
  steps: TraceStep[];
  decision: Decision | null;
  /** Set when the run crashed outside the agent loop (a bug, not a model failure). */
  error: string | null;
}

export interface EvalFileSummary {
  file: string;
  label: string;
  started_at: string;
  finished_at: string;
  model: string;
  prompt_version: string;
  git_sha: string;
  repeat: number;
  summary: Summary;
}

/** A result file plus per-run latency and tokens, so the console does not have to walk the cases. */
export interface EvalDetail extends RunStats {
  file: string;
  result: EvalResult;
}

/** The comparison without the two full result files, which can be several MB. */
export type CompareResponse = Omit<Comparison, "a" | "b"> & { a: EvalFileSummary; b: EvalFileSummary };
