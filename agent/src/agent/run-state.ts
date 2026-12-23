import type { ChatMessage } from "../llm/provider.ts";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";
import type { FailureReason, Trace, TraceStep } from "./trace.ts";

/**
 * What one run accumulates while it goes: the chat history, the steps, and how it ended.
 * The loop and the tool-call handling write to it; the trace is built from it at the end.
 */
export class RunState {
  readonly steps: TraceStep[] = [];
  readonly warnings: string[] = [];
  readonly proposals: Trace["proposals"] = [];
  readonly suspicious: Trace["suspicious_text"] = [];
  diagnosis: Diagnosis | null = null;
  failure: { reason: FailureReason; detail: string } | null = null;
  /** The model has been told once to stop answering in plain text. */
  remindedAboutText = false;

  readonly messages: ChatMessage[];
  readonly #onStep: ((step: TraceStep) => void) | undefined;

  constructor(messages: ChatMessage[], onStep?: (step: TraceStep) => void) {
    this.messages = messages;
    this.#onStep = onStep;
  }

  get finished(): boolean {
    return this.diagnosis !== null || this.failure !== null;
  }

  addStep(step: TraceStep): void {
    this.steps.push(step);
    this.#onStep?.(step);
  }

  fail(reason: FailureReason, detail: string): void {
    this.failure = { reason, detail };
  }
}
