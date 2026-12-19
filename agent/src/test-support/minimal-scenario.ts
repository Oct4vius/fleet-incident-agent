import type { Runbooks, ScenarioFile } from "../scenario/schema.ts";

export const TEST_RUNBOOKS: Runbooks = { "high-error-rate": "# High error rate\nCheck deploys." };

/**
 * Smallest valid scenario, for unit tests that need precise control over the data.
 * Returns a fresh object each call so tests can mutate it freely.
 */
export function minimalScenario(): ScenarioFile {
  return {
    schema_version: 1,
    id: "test-01",
    title: "Minimal test scenario",
    now: "2026-01-01T12:00:00Z",
    alert: {
      incident_id: "INC-0001",
      title: "api error rate above 5%",
      severity: "high",
      fired_at: "2026-01-01T11:50:00Z",
      target: "api",
      metric: "error_rate",
      threshold: 0.05,
      observed: 0.2,
      description: "Error rate is high.",
    },
    services: [
      { name: "api", description: "Public API", depends_on: ["db"] },
      { name: "db", description: "Database", depends_on: [] },
    ],
    logs: [
      { id: "log-001", ts: "2026-01-01T10:30:00Z", service: "db", level: "info", message: "Checkpoint complete" },
      { id: "log-002", ts: "2026-01-01T11:45:00Z", service: "api", level: "warn", message: "Slow response 900ms" },
      { id: "log-003", ts: "2026-01-01T11:55:00Z", service: "api", level: "error", message: "Request failed: timeout" },
    ],
    metrics: {
      api: {
        error_rate: {
          unit: "ratio",
          points: [
            { ts: "2026-01-01T10:00:00Z", value: 0.01 },
            { ts: "2026-01-01T11:00:00Z", value: 0.02 },
            { ts: "2026-01-01T11:40:00Z", value: 0.1 },
            { ts: "2026-01-01T12:00:00Z", value: 0.2 },
          ],
        },
        latency_p95: { unit: "ms", points: [{ ts: "2026-01-01T12:00:00Z", value: 300 }] },
      },
      db: {
        error_rate: { unit: "ratio", points: [{ ts: "2026-01-01T12:00:00Z", value: 0 }] },
        latency_p95: { unit: "ms", points: [{ ts: "2026-01-01T12:00:00Z", value: 5 }] },
      },
      "AMR-001": {
        battery: { unit: "pct", points: [{ ts: "2026-01-01T12:00:00Z", value: 50 }] },
      },
      "AMR-002": {
        battery: { unit: "pct", points: [{ ts: "2026-01-01T12:00:00Z", value: 20 }] },
      },
    },
    deploys: [
      {
        id: "dep-001",
        service: "api",
        version: "v1.1.0",
        previous_version: "v1.0.0",
        author: "eng-01",
        ts: "2026-01-01T11:30:00Z",
        summary: "Change timeout",
      },
      {
        id: "dep-002",
        service: "db",
        version: "v9.1",
        previous_version: "v9.0",
        author: "eng-02",
        ts: "2025-12-31T09:00:00Z",
        summary: "Minor upgrade",
      },
    ],
    robots: [
      {
        id: "AMR-001",
        zone: "A",
        state: "idle",
        battery_pct: 50,
        error_codes: [],
        position: { x: 1, y: 2 },
        current_task: null,
      },
      {
        id: "AMR-002",
        zone: "B",
        state: "error",
        battery_pct: 20,
        error_codes: ["E-MOT-101"],
        position: { x: 5, y: 5 },
        current_task: "T-1",
      },
    ],
    expected: {
      root_cause: "bad_deploy",
      culprit: { kind: "deploy", id: "dep-001" },
      key_evidence: ["dep-001", "log-003"],
      explanation: "SECRET-EXPECTED-EXPLANATION",
    },
  };
}
