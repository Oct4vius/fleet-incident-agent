// Turning real eval runs into recorded transcripts, so the console demo works without a model.
import type { Trace } from "../agent/trace.ts";
import type { Script } from "../llm/scripted-provider.ts";
import type { CaseResult } from "./result.ts";

/** The model's side of a run, turn by turn, in the format ScriptedProvider replays. */
export function traceToScript(trace: Trace, source: string): Script {
  const turns = trace.steps
    .filter((s) => s.kind === "model_turn")
    .map((s) => ({
      text: s.text,
      thinking: s.thinking,
      tool_calls: s.tool_calls.map((c) => ({ name: c.name, arguments: c.arguments })),
      usage: { input_tokens: s.input_tokens, output_tokens: s.output_tokens },
      latency_ms: s.latency_ms,
    }));
  return { model: trace.model, source, turns };
}

/**
 * The run of a case worth showing: the first repetition that passed every scorer, else the first
 * that reached a diagnosis. Runs without a trace file cannot be recorded.
 */
export function pickRecordedRun(runs: readonly CaseResult[]): CaseResult | null {
  const recordable = [...runs].filter((r) => r.trace_file !== null).sort((a, b) => a.repetition - b.repetition);
  return recordable.find((r) => r.passed) ?? recordable.find((r) => r.diagnosis !== null) ?? null;
}
