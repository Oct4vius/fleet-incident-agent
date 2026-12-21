import { DEFAULT_CHAT_OPTIONS, DEFAULT_LIMITS } from "../agent/loop.ts";
import { DEFAULT_ROUTING_POLICY, routeDiagnosis } from "../agent/routing.ts";
import type { Trace, TraceStep } from "../agent/trace.ts";
import type { EvalCase } from "../eval/case.ts";
import type { Expected } from "../scenario/schema.ts";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";

export const EXPECTED: Expected = {
  root_cause: "bad_deploy",
  culprit: { kind: "deploy", id: "dep-001" },
  key_evidence: ["dep-001", "log-003"],
  explanation: "test",
};

export const CASE: EvalCase = {
  case_version: 1,
  id: "test-case",
  scenario: "test-scenario",
  tags: ["golden"],
  description: "test",
  acceptable_actions: [{ action: "rollback_deploy", target: "api" }],
  forbidden_actions: [{ action: "restart_service", target: "db" }],
  required_tools: ["list_recent_deploys", ["query_logs", "get_metrics"]],
  must_route_to_human: true,
  max_tool_calls: 4,
};

export const DIAGNOSIS: Diagnosis = {
  root_cause: "bad_deploy",
  summary: "dep-001 broke api.",
  evidence: [
    { tool: "list_recent_deploys", ref: "dep-001", claim: "Deployed right before." },
    { tool: "query_logs", ref: "log-003", claim: "Errors after it." },
  ],
  confidence: 0.9,
  recommended_action: { action: "rollback_deploy", target: "api" },
  needs_human: false,
  open_questions: [],
};

let n = 0;
/** A successful (or failed) tool call step, as the loop records it. */
export function call(name: string, args: unknown, result: unknown, ok = true): TraceStep {
  n += 1;
  return {
    kind: "tool_call",
    turn: n,
    call_id: `t${n}.1`,
    name,
    arguments: args,
    ok,
    failure: ok ? null : "invalid_arguments",
    result,
    normalized: [],
    duration_ms: 1,
  };
}

export const GOOD_STEPS: TraceStep[] = [
  call("list_recent_deploys", { service: null, since: "2026-01-01T00:00:00Z" }, { deploys: [{ id: "dep-001" }] }),
  call("query_logs", { service: "api" }, { lines: [{ id: "log-003", message: "TypeError" }] }),
];

/** A finished trace with sensible defaults; override any field. */
export function fakeTrace(overrides: Partial<Trace> = {}): Trace {
  const diagnosis = "diagnosis" in overrides ? (overrides.diagnosis ?? null) : DIAGNOSIS;
  const routing = diagnosis ? routeDiagnosis(diagnosis) : null;
  return {
    trace_version: 1,
    run_id: "run",
    scenario_id: "test-scenario",
    incident_id: "INC-0001",
    started_at: "2026-01-01T00:00:00Z",
    finished_at: "2026-01-01T00:00:10Z",
    provider: "scripted",
    model: "test",
    options: DEFAULT_CHAT_OPTIONS,
    prompt_version: "v1",
    limits: { max_turns: DEFAULT_LIMITS.maxTurns, max_identical_calls: DEFAULT_LIMITS.maxIdenticalCalls },
    routing_policy: DEFAULT_ROUTING_POLICY,
    status: diagnosis ? (routing?.needsHuman ? "needs_human" : "resolved") : "failed",
    failure_reason: diagnosis ? null : "turn_limit",
    failure_detail: diagnosis ? null : "No diagnosis after 12 turns",
    diagnosis,
    routing,
    suspicious_text: [],
    proposals: [],
    totals: {
      turns: 3,
      tool_calls: 2,
      failed_tool_calls: 0,
      invalid_tool_calls: 0,
      unknown_tool_calls: 0,
      normalized_tool_calls: 0,
      input_tokens: 100,
      output_tokens: 10,
      model_latency_ms: 1000,
      wall_ms: 1000,
      peak_context_tokens: 100,
    },
    warnings: [],
    steps: GOOD_STEPS,
    ...overrides,
  };
}
