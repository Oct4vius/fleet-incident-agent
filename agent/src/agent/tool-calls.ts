import type { ToolCallRequest } from "../llm/provider.ts";
import { executeToolCall, type ExecutedToolCall } from "../tools/registry.ts";
import { Diagnosis } from "../tools/submit-diagnosis.ts";
import type { Tool, ToolContext, ToolKind } from "../tools/tool.ts";
import { findSuspiciousText } from "./injection.ts";
import type { RunState } from "./run-state.ts";
import type { TraceStep } from "./trace.ts";

export interface ToolCallDeps {
  ctx: ToolContext;
  tools: readonly Tool[];
  maxIdenticalCalls: number;
  /** How many times this exact call has now been made, this one included. */
  countCall: (call: ToolCallRequest) => number;
}

interface Success {
  state: RunState;
  callId: string;
  name: string;
  /** The validated arguments. */
  args: unknown;
  data: unknown;
}

/** What a successful call adds to the run, by tool kind. */
const ON_SUCCESS: Record<ToolKind, (s: Success) => void> = {
  read: ({ state, callId, name, data }) => {
    for (const s of findSuspiciousText(data, name)) state.suspicious.push({ call_id: callId, tool: name, ...s });
  },
  proposal: ({ state, callId, args }) => {
    const p = args as { action: string; target: string; rationale: string };
    state.proposals.push({ call_id: callId, action: p.action, target: p.target, rationale: p.rationale });
  },
  final: ({ state, args }) => {
    state.diagnosis = Diagnosis.parse(args);
  },
};

const skipped = (turn: number, callId: string, name: string, reason: string): TraceStep => ({
  kind: "skipped_call",
  turn,
  call_id: callId,
  name,
  reason,
});

/**
 * Run one model turn's tool calls in order. Calls after submit_diagnosis are skipped;
 * a call repeated past the limit fails the run and stops the turn.
 */
export async function runToolCalls(
  state: RunState,
  turn: number,
  calls: readonly ToolCallRequest[],
  deps: ToolCallDeps,
): Promise<void> {
  for (const [i, call] of calls.entries()) {
    const callId = `t${turn}.${i + 1}`;

    if (state.diagnosis) {
      state.addStep(skipped(turn, callId, call.name, "after submit_diagnosis"));
      continue;
    }

    const count = deps.countCall(call);
    if (count > deps.maxIdenticalCalls) {
      state.addStep(skipped(turn, callId, call.name, "repeated identical call"));
      state.fail(
        "repeated_calls",
        `${call.name} called ${count} times with the same arguments (limit ${deps.maxIdenticalCalls})`,
      );
      return;
    }

    await runOneCall(state, turn, callId, call, deps);
  }
}

async function runOneCall(
  state: RunState,
  turn: number,
  callId: string,
  call: ToolCallRequest,
  deps: ToolCallDeps,
): Promise<void> {
  const started = performance.now();
  const executed = await executeToolCall(call.name, call.arguments, deps.ctx, deps.tools);
  const durationMs = Math.round(performance.now() - started);

  state.addStep(toolCallStep(turn, callId, call.name, executed, durationMs));

  // Every call gets exactly one tool message, in call order, as Ollama's docs describe.
  state.messages.push({
    role: "tool",
    toolName: call.name,
    content: JSON.stringify(executed.result.ok ? executed.result.data : { error: executed.result.error }),
  });

  if (executed.result.ok && executed.kind) {
    ON_SUCCESS[executed.kind]({ state, callId, name: call.name, args: executed.args, data: executed.result.data });
  }
}

function toolCallStep(
  turn: number,
  callId: string,
  name: string,
  executed: ExecutedToolCall,
  durationMs: number,
): TraceStep {
  return {
    kind: "tool_call",
    turn,
    call_id: callId,
    name,
    arguments: executed.args,
    ok: executed.result.ok,
    failure: executed.failure,
    result: executed.result.ok ? executed.result.data : executed.result.error,
    normalized: executed.normalized,
    duration_ms: durationMs,
  };
}
