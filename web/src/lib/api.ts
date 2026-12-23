import type {
  CompareResponse,
  Decision,
  EvalDetail,
  EvalFileSummary,
  HealthResponse,
  IncidentDetail,
  IncidentSummary,
  ProviderKind,
  ScenarioSummary,
} from "../../../agent/src/server/api-types.ts";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** The one place that talks HTTP: JSON in, JSON out, the server's error message on failure. */
async function request<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new ApiError(json?.error ?? `Request failed (HTTP ${res.status})`, res.status);
  return json as T;
}

const q = encodeURIComponent;

export const api = {
  health: () => request<HealthResponse>("/health"),
  scenarios: () => request<ScenarioSummary[]>("/scenarios"),
  incidents: () => request<IncidentSummary[]>("/incidents"),
  incident: (runId: string) => request<IncidentDetail>(`/incidents/${q(runId)}`),
  startIncident: (scenarioId: string, provider: ProviderKind) =>
    request<{ run_id: string }>("/incidents", { scenario_id: scenarioId, provider }),
  decide: (runId: string, decision: Decision["decision"], note: string | null) =>
    request<Decision>(`/incidents/${q(runId)}/decision`, { decision, note }),
  evals: () => request<EvalFileSummary[]>("/evals"),
  evalDetail: (file: string) => request<EvalDetail>(`/evals/${q(file)}`),
  compare: (a: string, b: string) => request<CompareResponse>(`/compare?a=${q(a)}&b=${q(b)}`),
};
