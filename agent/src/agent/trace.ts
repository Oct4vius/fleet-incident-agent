import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ChatOptions, ProviderTimings, ToolCallRequest } from "../llm/provider.ts";
import { writeJsonFile } from "../shared/json-file.ts";
import type { CallFailure } from "../tools/registry.ts";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";
import type { SuspiciousText } from "./injection.ts";
import type { RoutingDecision, RoutingPolicy } from "./routing.ts";

export const TRACES_DIR = fileURLToPath(new URL("../../../traces/", import.meta.url));

/**
 * resolved:    diagnosis accepted without a human.
 * needs_human: diagnosis waits for a person to approve or reject.
 * failed:      no valid diagnosis; failure_reason says why.
 */
export type RunStatus = "resolved" | "needs_human" | "failed";

export type FailureReason = "no_diagnosis" | "turn_limit" | "repeated_calls" | "provider_error";

export type TraceStep =
  | {
      kind: "model_turn";
      turn: number;
      latency_ms: number;
      timings: ProviderTimings | null;
      input_tokens: number;
      output_tokens: number;
      cached_input_tokens: number | null;
      done_reason: string | null;
      text: string;
      thinking: string | null;
      tool_calls: ToolCallRequest[];
    }
  | {
      kind: "tool_call";
      turn: number;
      /** Stable id for this call within the run, e.g. "t2.1" = turn 2, first call. */
      call_id: string;
      name: string;
      arguments: unknown;
      ok: boolean;
      failure: CallFailure | null;
      /** The tool's data when ok, otherwise the error message the model saw. */
      result: unknown;
      /** Fixes validation made instead of rejecting the call (see executeToolCall). */
      normalized: string[];
      duration_ms: number;
    }
  | { kind: "skipped_call"; turn: number; call_id: string; name: string; reason: string }
  | { kind: "reminder"; turn: number; content: string };

export interface Trace {
  trace_version: 1;
  run_id: string;
  scenario_id: string;
  incident_id: string;
  started_at: string;
  finished_at: string;
  provider: string;
  model: string;
  options: ChatOptions;
  prompt_version: string;
  limits: { max_turns: number; max_identical_calls: number };
  routing_policy: RoutingPolicy;
  status: RunStatus;
  failure_reason: FailureReason | null;
  failure_detail: string | null;
  diagnosis: Diagnosis | null;
  routing: RoutingDecision | null;
  /** Text in read-tool results that addressed an AI agent, found in code (see injection.ts). */
  suspicious_text: (SuspiciousText & { call_id: string; tool: string })[];
  /** Actions recorded with propose_action. Nothing here was executed. */
  proposals: { call_id: string; action: string; target: string; rationale: string }[];
  totals: {
    turns: number;
    tool_calls: number;
    /** Calls that came back as errors, by kind. */
    failed_tool_calls: number;
    invalid_tool_calls: number;
    unknown_tool_calls: number;
    /** Calls accepted only after filling omitted nullable fields or dropping unknown keys. */
    normalized_tool_calls: number;
    input_tokens: number;
    output_tokens: number;
    /** Sum of model latency. Tool time is tiny with fixtures and is in each step. */
    model_latency_ms: number;
    wall_ms: number;
    /** Largest prompt + output of any single turn: how close the run came to the context window. */
    peak_context_tokens: number;
  };
  warnings: string[];
  steps: TraceStep[];
}

export async function writeTrace(trace: Trace, dir: string = TRACES_DIR): Promise<string> {
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${trace.run_id}.json`);
  await writeJsonFile(path, trace);
  return path;
}
