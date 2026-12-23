import { randomUUID } from "node:crypto";
import type { FleetData } from "../fleet/fleet-data.ts";
import type { ChatOptions, ChatResult, LlmProvider } from "../llm/provider.ts";
import { errorMessage } from "../shared/text.ts";
import { TOOLS, toModelTools } from "../tools/registry.ts";
import type { Tool } from "../tools/tool.ts";
import { identicalCallCounter } from "./identical-calls.ts";
import { alertMessage, NO_TOOL_CALL_REMINDER, PROMPT_VERSION, systemPrompt } from "./prompt.ts";
import { DEFAULT_ROUTING_POLICY, routeDiagnosis, type RoutingDecision, type RoutingPolicy } from "./routing.ts";
import { RunState } from "./run-state.ts";
import { runToolCalls } from "./tool-calls.ts";
import { computeTotals } from "./totals.ts";
import type { RunStatus, Trace, TraceStep } from "./trace.ts";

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
  /** Use this run id instead of generating one, so a caller can follow the run while it is going. */
  runId?: string;
  /** Called after every step, for live progress output. */
  onStep?: (step: TraceStep) => void;
}

export function newRunId(scenarioId: string, at: Date = new Date()): string {
  return `${at.toISOString().replace(/[:.]/g, "-")}-${scenarioId}-${randomUUID().slice(0, 8)}`;
}

/** RunConfig with every default filled in. */
interface Settings {
  options: ChatOptions;
  limits: Limits;
  policy: RoutingPolicy;
  tools: readonly Tool[];
}

function settingsOf(config: RunConfig): Settings {
  return {
    options: config.options ?? DEFAULT_CHAT_OPTIONS,
    limits: config.limits ?? DEFAULT_LIMITS,
    policy: config.routingPolicy ?? DEFAULT_ROUTING_POLICY,
    tools: config.tools ?? TOOLS,
  };
}

/**
 * Run the agent on one incident until it submits a diagnosis or a limit stops it.
 * Never throws for model mistakes or provider failures: they end up in the trace.
 */
export async function runIncident(config: RunConfig): Promise<Trace> {
  const settings = settingsOf(config);
  const { options, limits, tools } = settings;
  const toolDefs = toModelTools(tools);
  const startedAt = new Date();

  const alert = await config.fleet.getIncident(config.incidentId);
  if (!alert) throw new Error(`Incident ${config.incidentId} does not exist in scenario ${config.scenarioId}`);

  const state = new RunState(
    [
      { role: "system", content: systemPrompt(limits.maxTurns) },
      { role: "user", content: alertMessage(alert) },
    ],
    config.onStep,
  );
  const toolDeps = {
    ctx: { fleet: config.fleet },
    tools,
    maxIdenticalCalls: limits.maxIdenticalCalls,
    countCall: identicalCallCounter(),
  };

  for (let turn = 1; !state.finished; turn++) {
    if (turn > limits.maxTurns) {
      state.fail("turn_limit", `No diagnosis after ${limits.maxTurns} turns`);
      break;
    }

    let res: ChatResult;
    try {
      res = await config.provider.chat(state.messages, toolDefs, options);
    } catch (err) {
      state.fail("provider_error", errorMessage(err));
      break;
    }

    recordModelTurn(state, turn, res, options.numCtx);
    if (res.toolCalls.length === 0) remindOrFail(state, turn);
    else await runToolCalls(state, turn, res.toolCalls, toolDeps);
  }

  return assembleTrace(config, settings, state, startedAt);
}

function recordModelTurn(state: RunState, turn: number, res: ChatResult, numCtx: number): void {
  state.addStep({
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
  state.warnings.push(...turnWarnings(turn, res, numCtx));
  state.messages.push({ role: "assistant", content: res.text, thinking: res.thinking, toolCalls: res.toolCalls });
}

/** Signs that a turn ran into the model's output or context limits. */
function turnWarnings(turn: number, res: ChatResult, numCtx: number): string[] {
  const warnings: string[] = [];
  if (res.doneReason === "length") warnings.push(`turn ${turn}: output was cut off (done_reason "length")`);
  const used = res.usage.inputTokens + res.usage.outputTokens;
  if (used >= 0.9 * numCtx) warnings.push(`turn ${turn}: ${used} tokens used of a ${numCtx} context window`);
  return warnings;
}

/** A plain-text answer gets one reminder to call submit_diagnosis; a second one fails the run. */
function remindOrFail(state: RunState, turn: number): void {
  if (state.remindedAboutText) {
    state.fail("no_diagnosis", "Answered in plain text twice instead of calling submit_diagnosis");
    return;
  }
  state.remindedAboutText = true;
  state.messages.push({ role: "user", content: NO_TOOL_CALL_REMINDER });
  state.addStep({ kind: "reminder", turn, content: NO_TOOL_CALL_REMINDER });
}

function runStatus(state: RunState, routing: RoutingDecision | null): RunStatus {
  if (state.failure) return "failed";
  return routing?.needsHuman ? "needs_human" : "resolved";
}

function assembleTrace(config: RunConfig, settings: Settings, state: RunState, startedAt: Date): Trace {
  const { options, limits, policy } = settings;
  const routing = state.diagnosis ? routeDiagnosis(state.diagnosis, policy, state.suspicious) : null;
  const finishedAt = new Date();

  return {
    trace_version: 1,
    run_id: config.runId ?? newRunId(config.scenarioId, startedAt),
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
    status: runStatus(state, routing),
    failure_reason: state.failure?.reason ?? null,
    failure_detail: state.failure?.detail ?? null,
    diagnosis: state.diagnosis,
    routing,
    suspicious_text: state.suspicious,
    proposals: state.proposals,
    totals: computeTotals(state.steps, finishedAt.getTime() - startedAt.getTime()),
    warnings: state.warnings,
    steps: state.steps,
  };
}
