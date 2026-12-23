/**
 * A tool as the model sees it: the common function-tool shape that Ollama's /api/chat accepts.
 * Defined here, next to the provider interface that consumes it, so llm/ does not depend on tools/.
 */
export interface ModelToolDefinition {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** A tool call as the model asked for it. Arguments are unvalidated: the tool registry validates them. */
export interface ToolCallRequest {
  name: string;
  arguments: unknown;
}

/** Provider-neutral chat history. Each provider maps it to its own wire format. */
export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; thinking: string | null; toolCalls: ToolCallRequest[] }
  | { role: "tool"; toolName: string; content: string };

export interface ChatOptions {
  temperature: number;
  seed: number;
  /** Context window in tokens. Ollama defaults to 4096 on GPUs under 24 GB, too small for this agent. */
  numCtx: number;
  /** Ask the model to think before answering (only for models that support it). */
  think: boolean;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** Prompt tokens served from the provider's cache, when the provider reports it. */
  cachedInputTokens: number | null;
}

export interface ProviderTimings {
  totalMs: number | null;
  /** Time spent loading the model into memory. Large on the first call after a cold start. */
  loadMs: number | null;
  promptEvalMs: number | null;
  evalMs: number | null;
}

export interface ChatResult {
  /** Final text of the turn. Empty when the model only called tools. */
  text: string;
  thinking: string | null;
  toolCalls: ToolCallRequest[];
  usage: Usage;
  /** Wall-clock time of the request, measured by us. */
  latencyMs: number;
  /** The provider's own timings, when it reports them (Ollama does, in nanoseconds; converted to ms). */
  timings: ProviderTimings | null;
  model: string;
  /** Why generation stopped, as the provider reports it (e.g. "stop", "length"). */
  doneReason: string | null;
}

/**
 * The agent loop's only view of a model. OllamaProvider is the real one;
 * ScriptedProvider replays recorded responses so tests and CI never need a model.
 * A hosted provider could be added behind the same interface later; none exists.
 */
export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  chat(messages: ChatMessage[], tools: ModelToolDefinition[], options: ChatOptions): Promise<ChatResult>;
}

export class LlmError extends Error {
  override name = "LlmError";
}
