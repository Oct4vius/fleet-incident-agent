// Re-exported so components import API shapes from one place.
export type {
  CompareResponse,
  Decision,
  EvalDetail,
  EvalFileSummary,
  HealthResponse,
  IncidentDetail,
  IncidentStatus,
  IncidentSummary,
  ProviderKind,
  ScenarioSummary,
} from "../../../agent/src/server/api-types.ts";
export type { Trace, TraceStep } from "../../../agent/src/agent/trace.ts";
export type { Diagnosis } from "../../../agent/src/tools/submit-diagnosis.ts";
