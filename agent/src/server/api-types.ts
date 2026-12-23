// Shapes the HTTP API returns. The web console imports these as types only.
import type { Trace, TraceStep } from "../agent/trace.ts";
import type { Comparison } from "../eval/compare.ts";
import type { EvalResult, Summary } from "../eval/runner.ts";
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
}

export type IncidentStatus = Trace["status"] | "running";

export interface Decision {
  decision: "approved" | "rejected";
  note: string | null;
  decided_at: string;
  /** Single local user, no auth (brief, section 8). */
  decided_by: "local-operator";
  /** M5 records decisions only. Executing an approved action against the simulator comes with M7. */
  executed: false;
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

export interface EvalDetail {
  file: string;
  result: EvalResult;
  /** Per-run model latency and tokens, so the console does not have to walk the cases. */
  latency_ms: { p50: number | null; p95: number | null };
  tokens_per_run: { input: number; output: number } | null;
}

/** The comparison without the two full result files, which can be several MB. */
export type CompareResponse = Omit<Comparison, "a" | "b"> & { a: EvalFileSummary; b: EvalFileSummary };
