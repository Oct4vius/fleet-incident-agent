import * as z from "zod";
import { readJsonFile } from "../shared/json-file.ts";
import {
  LlmError,
  type ChatMessage, type ChatOptions, type ChatResult, type LlmProvider, type ModelToolDefinition } from "./provider.ts";

/** One recorded model turn. */
export const ScriptedTurn = z.strictObject({
  text: z.string().default(""),
  thinking: z.string().nullable().default(null),
  tool_calls: z.array(z.strictObject({ name: z.string(), arguments: z.unknown() })).default([]),
  usage: z
    .strictObject({ input_tokens: z.int().min(0), output_tokens: z.int().min(0) })
    .default({ input_tokens: 0, output_tokens: 0 }),
  latency_ms: z.int().min(0).default(0),
});
export type ScriptedTurn = z.input<typeof ScriptedTurn>;

/** File format for recorded transcripts (tests, CI, replays of real runs). */
export const Script = z.strictObject({
  model: z.string().min(1),
  /** Where a recording of a real run came from, e.g. the eval result, case and repetition. */
  source: z.string().optional(),
  turns: z.array(ScriptedTurn).min(1),
});
export type Script = z.input<typeof Script>;

/** Replays recorded responses in order. No model, no network, no cost. */
export class ScriptedProvider implements LlmProvider {
  readonly name = "scripted";
  readonly model: string;
  readonly #turns: z.output<typeof ScriptedTurn>[];
  #next = 0;
  /** What the loop sent on each call, for assertions in tests. */
  readonly calls: { messages: ChatMessage[]; tools: ModelToolDefinition[]; options: ChatOptions }[] = [];

  constructor(script: Script) {
    const parsed = Script.parse(script);
    this.model = parsed.model;
    this.#turns = parsed.turns;
  }

  static async fromFile(path: string): Promise<ScriptedProvider> {
    return new ScriptedProvider(Script.parse(await readJsonFile(path)));
  }

  chat(messages: ChatMessage[], tools: ModelToolDefinition[], options: ChatOptions): Promise<ChatResult> {
    this.calls.push({ messages: structuredClone(messages), tools, options });
    const turn = this.#turns[this.#next];
    if (!turn) {
      return Promise.reject(new LlmError(`Script exhausted after ${this.#turns.length} turns`));
    }
    this.#next += 1;
    return Promise.resolve({
      text: turn.text,
      thinking: turn.thinking,
      toolCalls: turn.tool_calls.map((c) => ({ name: c.name, arguments: c.arguments })),
      usage: { inputTokens: turn.usage.input_tokens, outputTokens: turn.usage.output_tokens, cachedInputTokens: null },
      latencyMs: turn.latency_ms,
      timings: null,
      model: this.model,
      doneReason: "stop",
    });
  }
}
