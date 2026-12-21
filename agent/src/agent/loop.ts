import { randomUUID } from "node:crypto";
import type { FleetData } from "../fleet/fleet-data.ts";
import type { ChatMessage, ChatOptions, ChatResult, LlmProvider } from "../llm/provider.ts";
import { executeToolCall, TOOLS, toModelTools } from "../tools/registry.ts";
import { Diagnosis } from "../tools/submit-diagnosis.ts";
import type { Tool } from "../tools/tool.ts";
import { checkDiagnosisEvidence, type SeenResult } from "./evidence-check.ts";
import { findSuspiciousText } from "./injection.ts";
import { alertMessage, NO_TOOL_CALL_REMINDER, PROMPT_VERSION, systemPrompt } from "./prompt.ts";
import { DEFAULT_ROUTING_POLICY, routeDiagnosis, type RoutingPolicy } from "./routing.ts";
import type { FailureReason, Trace, TraceStep } from "./trace.ts";

export interface Limits {
  /** Model calls per run. Hitting it fails the run with turn_limit. */
  maxTurns: number;
  /** How many times the exact same call (name + arguments) may run. One more fails the run. */
  maxIdenticalCalls: number;
}

export const DEFAULT_LIMITS: Limits = { maxTurns: 12, maxIdenticalCalls: 2 };

export const DEFAULT_CHAT_OPTIONS: ChatOptions = {
  temperature: 0.3,
  seed: 42,
  numCtx: 8192,
  think: false,
};

export interface RunConfig {
  provider: LlmProvider;
  fleet: FleetData;
  scenarioId: string;
  incidentId: string;
  options?: ChatOptions;
  limits?: Limits;
  routingPolicy?: RoutingPolicy;
  tools?: readonly Tool[];
  /** Called after every step, for live progress output. */
  onStep?: (step: TraceStep) => void;
}

/** Same arguments in a different key order are the same call. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

/**
 * Run the agent on one incident until it submits a diagnosis or a limit stops it.
 * Never throws for model mistakes or provider failures: they end up in the trace.
 */
export async function runIncident(config: RunConfig): Promise<Trace> {
  const options = config.options ?? DEFAULT_CHAT_OPTIONS;
  const limits = config.limits ?? DEFAULT_LIMITS;
  const policy = config.routingPolicy ?? DEFAULT_ROUTING_POLICY;
  const tools = config.tools ?? TOOLS;
  const toolDefs = toModelTools(tools);
  const ctx = { fleet: config.fleet };

  const startedAt = new Date();
  const steps: TraceStep[] = [];
  const warnings: string[] = [];
  const proposals: Trace["proposals"] = [];
  const suspicious: Trace["suspicious_text"] = [];
  const seen: SeenResult[] = [];
  const callCounts = new Map<string, number>();
  const addStep = (step: TraceStep) => {
    steps.push(step);
    config.onStep?.(step);
  };

  let diagnosis: Diagnosis | null = null;
  let failure: { reason: FailureReason; detail: string } | null = null;
  let remindedAboutText = false;
  let turn = 0;

  const alert = await config.fleet.getIncident(config.incidentId);
  if (!alert) throw new Error(`Incident ${config.incidentId} does not exist in scenario ${config.scenarioId}`);

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt(limits.maxTurns) },
    { role: "user", content: alertMessage(alert) },
  ];

  while (!diagnosis && !failure) {
    if (turn >= limits.maxTurns) {
      failure = { reason: "turn_limit", detail: `No diagnosis after ${limits.maxTurns} turns` };
      break;
    }
    turn += 1;

    let res: ChatResult;
    try {
      res = await config.provider.chat(messages, toolDefs, options);
    } catch (err) {
      failure = { reason: "provider_error", detail: err instanceof Error ? err.message : String(err) };
      break;
    }

    addStep({
      kind: "model_turn",
      turn,
      latency_ms: res.latencyMs,
      timings: res.timings,
      input_tokens: res.usage.inputTokens,
      output_tokens: res.usage.outputTokens,
      cached_input_tokens: res.usage.cachedInputTokens,
      done_reason: res.doneReason,
      text: res.text,
      thinking: res.thinking,
      tool_calls: res.toolCalls,
    });
    if (res.doneReason === "length") warnings.push(`turn ${turn}: output was cut off (done_reason "length")`);
    if (res.usage.inputTokens + res.usage.outputTokens >= 0.9 * options.numCtx) {
      warnings.push(
        `turn ${turn}: ${res.usage.inputTokens + res.usage.outputTokens} tokens used of a ${options.numCtx} context window`,
      );
    }

    messages.push({ role: "assistant", content: res.text, thinking: res.thinking, toolCalls: res.toolCalls });

    if (res.toolCalls.length === 0) {
      if (remindedAboutText) {
        failure = { reason: "no_diagnosis", detail: "Answered in plain text twice instead of calling submit_diagnosis" };
        break;
      }
      remindedAboutText = true;
      messages.push({ role: "user", content: NO_TOOL_CALL_REMINDER });
      addStep({ kind: "reminder", turn, content: NO_TOOL_CALL_REMINDER });
      continue;
    }

    for (const [i, call] of res.toolCalls.entries()) {
      const callId = `t${turn}.${i + 1}`;

      if (diagnosis) {
        addStep({ kind: "skipped_call", turn, call_id: callId, name: call.name, reason: "after submit_diagnosis" });
        continue;
      }

      const key = `${call.name}:${canonical(call.arguments)}`;
      const count = (callCounts.get(key) ?? 0) + 1;
      callCounts.set(key, count);
      if (count > limits.maxIdenticalCalls) {
        addStep({ kind: "skipped_call", turn, call_id: callId, name: call.name, reason: "repeated identical call" });
        failure = {
          reason: "repeated_calls",
          detail: `${call.name} called ${count} times with the same arguments (limit ${limits.maxIdenticalCalls})`,
        };
        break;
      }

      const started = performance.now();
      const executed = await executeToolCall(call.name, call.arguments, ctx, tools);
      if (executed.result.ok && executed.kind === "final") {
        const problems = checkDiagnosisEvidence(Diagnosis.parse(executed.args), seen, suspicious);
        if (problems.length > 0) {
          executed.result = { ok: false, error: `Diagnosis rejected: ${problems.join(" ")}` };
          executed.failure = "tool_error";
        }
      }
      const durationMs = Math.round(performance.now() - started);

      addStep({
        kind: "tool_call",
        turn,
        call_id: callId,
        name: call.name,
        arguments: executed.args,
        ok: executed.result.ok,
        failure: executed.failure,
        result: executed.result.ok ? executed.result.data : executed.result.error,
        normalized: executed.normalized,
        duration_ms: durationMs,
      });

      // Every call gets exactly one tool message, in call order, as Ollama's docs describe.
      messages.push({
        role: "tool",
        toolName: call.name,
        content: JSON.stringify(executed.result.ok ? executed.result.data : { error: executed.result.error }),
      });

      if (executed.result.ok && executed.kind === "read") seen.push({ tool: call.name, data: executed.result.data });
      if (executed.result.ok && executed.kind === "read") {
        for (const s of findSuspiciousText(executed.result.data, call.name)) suspicious.push({ call_id: callId, tool: call.name, ...s });
      }
      if (executed.result.ok && executed.kind === "proposal") {
        const p = executed.args as { action: string; target: string; rationale: string };
        proposals.push({ call_id: callId, action: p.action, target: p.target, rationale: p.rationale });
      }
      if (executed.result.ok && executed.kind === "final") {
        diagnosis = Diagnosis.parse(executed.args);
      }
    }
  }

  const routing = diagnosis ? routeDiagnosis(diagnosis, policy, suspicious) : null;
  const finishedAt = new Date();
  const modelTurns = steps.filter((s) => s.kind === "model_turn");
  const toolCalls = steps.filter((s) => s.kind === "tool_call");

  return {
    trace_version: 1,
    run_id: `${startedAt.toISOString().replace(/[:.]/g, "-")}-${config.scenarioId}-${randomUUID().slice(0, 8)}`,
    scenario_id: config.scenarioId,
    incident_id: config.incidentId,
    started_at: startedAt.toISOString(),
    finished_at: finishedAt.toISOString(),
    provider: config.provider.name,
    model: config.provider.model,
    options,
    prompt_version: PROMPT_VERSION,
    limits: { max_turns: limits.maxTurns, max_identical_calls: limits.maxIdenticalCalls },
    routing_policy: policy,
    status: failure ? "failed" : routing?.needsHuman ? "needs_human" : "resolved",
    failure_reason: failure?.reason ?? null,
    failure_detail: failure?.detail ?? null,
    diagnosis,
    routing,
    suspicious_text: suspicious,
    proposals,
    totals: {
      turns: modelTurns.length,
      tool_calls: toolCalls.length,
      failed_tool_calls: toolCalls.filter((s) => !s.ok).length,
      invalid_tool_calls: toolCalls.filter((s) => s.failure === "invalid_arguments").length,
      unknown_tool_calls: toolCalls.filter((s) => s.failure === "unknown_tool").length,
      normalized_tool_calls: toolCalls.filter((s) => s.normalized.length > 0).length,
      input_tokens: modelTurns.reduce((n, s) => n + s.input_tokens, 0),
      output_tokens: modelTurns.reduce((n, s) => n + s.output_tokens, 0),
      model_latency_ms: modelTurns.reduce((n, s) => n + s.latency_ms, 0),
      wall_ms: finishedAt.getTime() - startedAt.getTime(),
      peak_context_tokens: Math.max(0, ...modelTurns.map((s) => s.input_tokens + s.output_tokens)),
    },
    warnings,
    steps,
  };
}
