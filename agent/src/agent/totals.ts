import type { Trace, TraceStep } from "./trace.ts";

/** The run's totals, derived from its steps. */
export function computeTotals(steps: readonly TraceStep[], wallMs: number): Trace["totals"] {
  const modelTurns = steps.filter((s) => s.kind === "model_turn");
  const toolCalls = steps.filter((s) => s.kind === "tool_call");
  return {
    turns: modelTurns.length,
    tool_calls: toolCalls.length,
    failed_tool_calls: toolCalls.filter((s) => !s.ok).length,
    invalid_tool_calls: toolCalls.filter((s) => s.failure === "invalid_arguments").length,
    unknown_tool_calls: toolCalls.filter((s) => s.failure === "unknown_tool").length,
    normalized_tool_calls: toolCalls.filter((s) => s.normalized.length > 0).length,
    input_tokens: modelTurns.reduce((n, s) => n + s.input_tokens, 0),
    output_tokens: modelTurns.reduce((n, s) => n + s.output_tokens, 0),
    model_latency_ms: modelTurns.reduce((n, s) => n + s.latency_ms, 0),
    wall_ms: wallMs,
    peak_context_tokens: Math.max(0, ...modelTurns.map((s) => s.input_tokens + s.output_tokens)),
  };
}
