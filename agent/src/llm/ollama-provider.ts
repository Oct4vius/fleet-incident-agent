import * as z from "zod";
import { errorMessage } from "../shared/text.ts";
import {
  LlmError,
  type ChatMessage, type ChatOptions, type ChatResult, type LlmProvider, type ModelToolDefinition } from "./provider.ts";

export const DEFAULT_OLLAMA_HOST = "http://localhost:11434";

// Only the fields we use. Loose objects: Ollama may add fields, and that must not break us.
const OllamaToolCall = z.looseObject({
  function: z.looseObject({
    name: z.string(),
    arguments: z.unknown(),
  }),
});

const OllamaChatResponse = z.looseObject({
  model: z.string(),
  message: z.looseObject({
    role: z.string(),
    content: z.string().default(""),
    thinking: z.string().optional(),
    tool_calls: z.array(OllamaToolCall).optional(),
  }),
  done: z.boolean(),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  prompt_eval_cached_count: z.number().optional(),
  eval_count: z.number().optional(),
  total_duration: z.number().optional(),
  load_duration: z.number().optional(),
  prompt_eval_duration: z.number().optional(),
  eval_duration: z.number().optional(),
});

const nsToMs = (ns: number | undefined) => (ns === undefined ? null : Math.round(ns / 1_000_000));

const OllamaError = z.looseObject({ error: z.string() });

export type FetchFn = typeof fetch;

export interface OllamaProviderConfig {
  model: string;
  host?: string;
  /** Per-request timeout. Local models can take minutes on a cold start. */
  timeoutMs?: number;
  /** Injected in tests; the real fetch otherwise. */
  fetchFn?: FetchFn;
}

/** Talks to a local Ollama server over its HTTP API (POST /api/chat, non-streaming). */
export class OllamaProvider implements LlmProvider {
  readonly name = "ollama";
  readonly model: string;
  readonly #host: string;
  readonly #timeoutMs: number;
  readonly #fetch: FetchFn;

  constructor(config: OllamaProviderConfig) {
    this.model = config.model;
    this.#host = (config.host ?? DEFAULT_OLLAMA_HOST).replace(/\/+$/, "");
    this.#timeoutMs = config.timeoutMs ?? 600_000;
    this.#fetch = config.fetchFn ?? fetch;
  }

  async chat(messages: ChatMessage[], tools: ModelToolDefinition[], options: ChatOptions): Promise<ChatResult> {
    const body = {
      model: this.model,
      messages: messages.map(toOllamaMessage),
      tools,
      stream: false,
      think: options.think,
      options: { temperature: options.temperature, seed: options.seed, num_ctx: options.numCtx },
    };

    const started = performance.now();
    const json = await this.#post("/api/chat", body);
    const latencyMs = Math.round(performance.now() - started);

    const parsed = OllamaChatResponse.safeParse(json);
    if (!parsed.success) {
      throw new LlmError(`Unexpected response from Ollama /api/chat:\n${z.prettifyError(parsed.error)}`);
    }
    return fromOllamaResponse(parsed.data, latencyMs);
  }

  /** Fails with a clear message if Ollama is not running or the model is not pulled or cannot call tools. */
  async checkReady(): Promise<{ capabilities: string[] }> {
    let show: unknown;
    try {
      show = await this.#post("/api/show", { model: this.model });
    } catch (err) {
      if (err instanceof LlmError && /not found/i.test(err.message)) {
        throw new LlmError(`Model ${this.model} is not pulled. Run: ollama pull ${this.model}`);
      }
      throw err;
    }
    const capabilities = z.looseObject({ capabilities: z.array(z.string()).default([]) }).parse(show).capabilities;
    if (!capabilities.includes("tools")) {
      throw new LlmError(`Model ${this.model} does not support tool calling (capabilities: ${capabilities.join(", ")}).`);
    }
    return { capabilities };
  }

  async #post(path: string, body: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.#fetch(`${this.#host}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (err) {
      throw new LlmError(`Cannot reach Ollama at ${this.#host} (${errorMessage(err)}). Is it running? Try: ollama list`);
    }
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      throw new LlmError(`Ollama ${path} returned non-JSON (HTTP ${response.status}): ${excerpt(text)}`);
    }
    if (!response.ok) {
      const error = OllamaError.safeParse(json);
      throw new LlmError(`Ollama ${path} failed (HTTP ${response.status}): ${error.success ? error.data.error : excerpt(text)}`);
    }
    return json;
  }
}

/** The start of a response body, for error messages. */
const excerpt = (text: string) => text.slice(0, 200);

/** Ollama's validated /api/chat response -> our neutral result. */
function fromOllamaResponse(res: z.infer<typeof OllamaChatResponse>, latencyMs: number): ChatResult {
  return {
    text: res.message.content,
    thinking: res.message.thinking ?? null,
    toolCalls: (res.message.tool_calls ?? []).map((c) => ({ name: c.function.name, arguments: c.function.arguments })),
    usage: {
      inputTokens: res.prompt_eval_count ?? 0,
      outputTokens: res.eval_count ?? 0,
      cachedInputTokens: res.prompt_eval_cached_count ?? null,
    },
    latencyMs,
    timings: {
      totalMs: nsToMs(res.total_duration),
      loadMs: nsToMs(res.load_duration),
      promptEvalMs: nsToMs(res.prompt_eval_duration),
      evalMs: nsToMs(res.eval_duration),
    },
    model: res.model,
    doneReason: res.done_reason ?? null,
  };
}

/** Our neutral message -> Ollama's wire format, as documented for tool calling. */
export function toOllamaMessage(m: ChatMessage): Record<string, unknown> {
  switch (m.role) {
    case "system":
    case "user":
      return { role: m.role, content: m.content };
    case "assistant":
      return {
        role: "assistant",
        content: m.content,
        ...(m.thinking ? { thinking: m.thinking } : {}),
        ...(m.toolCalls.length > 0
          ? {
              tool_calls: m.toolCalls.map((c, index) => ({
                type: "function",
                function: { index, name: c.name, arguments: c.arguments },
              })),
            }
          : {}),
      };
    case "tool":
      return { role: "tool", tool_name: m.toolName, content: m.content };
  }
}
