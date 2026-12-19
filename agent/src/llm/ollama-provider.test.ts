import { describe, expect, it } from "vitest";
import { toModelTools } from "../tools/registry.ts";
import { OllamaProvider, type FetchFn } from "./ollama-provider.ts";
import { LlmError, type ChatMessage } from "./provider.ts";

const OPTIONS = { temperature: 0.3, seed: 42, numCtx: 8192, think: false };

/** A fake fetch that records requests and answers with canned JSON. */
function fakeFetch(status: number, body: unknown) {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const fn: FetchFn = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const raw = typeof init?.body === "string" ? init.body : "{}";
    requests.push({ url, body: JSON.parse(raw) as Record<string, unknown> });
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { fn, requests };
}

// Shape taken from the Ollama /api/chat docs (tool calling, non-streaming).
const TOOL_CALL_RESPONSE = {
  model: "qwen3:8b",
  created_at: "2026-12-19T12:00:00Z",
  message: {
    role: "assistant",
    content: "",
    thinking: "I should look at the incident first.",
    tool_calls: [{ type: "function", function: { index: 0, name: "get_incident", arguments: { incident_id: "INC-1001" } } }],
  },
  done: true,
  done_reason: "stop",
  total_duration: 2_500_000_000,
  load_duration: 1_000_000_000,
  prompt_eval_count: 1800,
  prompt_eval_duration: 900_000_000,
  eval_count: 35,
  eval_duration: 600_000_000,
};

describe("OllamaProvider.chat", () => {
  it("sends model, messages, tools and options in Ollama's format", async () => {
    const { fn, requests } = fakeFetch(200, TOOL_CALL_RESPONSE);
    const provider = new OllamaProvider({ model: "qwen3:8b", host: "http://ollama.test:11434/", fetchFn: fn });
    const messages: ChatMessage[] = [
      { role: "system", content: "sys" },
      { role: "user", content: "alert" },
      { role: "assistant", content: "", thinking: "hmm", toolCalls: [{ name: "get_incident", arguments: { incident_id: "INC-1001" } }] },
      { role: "tool", toolName: "get_incident", content: '{"now":"..."}' },
    ];
    await provider.chat(messages, toModelTools(), OPTIONS);

    const [req] = requests;
    expect(req!.url).toBe("http://ollama.test:11434/api/chat");
    expect(req!.body).toMatchObject({
      model: "qwen3:8b",
      stream: false,
      think: false,
      options: { temperature: 0.3, seed: 42, num_ctx: 8192 },
    });
    expect(req!.body.tools).toHaveLength(9);
    expect(req!.body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "alert" },
      {
        role: "assistant",
        content: "",
        thinking: "hmm",
        tool_calls: [{ type: "function", function: { index: 0, name: "get_incident", arguments: { incident_id: "INC-1001" } } }],
      },
      { role: "tool", tool_name: "get_incident", content: '{"now":"..."}' },
    ]);
  });

  it("parses tool calls, thinking, token counts and timings", async () => {
    const provider = new OllamaProvider({ model: "qwen3:8b", fetchFn: fakeFetch(200, TOOL_CALL_RESPONSE).fn });
    const res = await provider.chat([], [], OPTIONS);
    expect(res).toMatchObject({
      text: "",
      thinking: "I should look at the incident first.",
      toolCalls: [{ name: "get_incident", arguments: { incident_id: "INC-1001" } }],
      usage: { inputTokens: 1800, outputTokens: 35, cachedInputTokens: null },
      timings: { totalMs: 2500, loadMs: 1000, promptEvalMs: 900, evalMs: 600 },
      model: "qwen3:8b",
      doneReason: "stop",
    });
  });

  it("treats a reply without tool_calls as final text", async () => {
    const body = { ...TOOL_CALL_RESPONSE, message: { role: "assistant", content: "Done." } };
    const res = await new OllamaProvider({ model: "m", fetchFn: fakeFetch(200, body).fn }).chat([], [], OPTIONS);
    expect(res.toolCalls).toEqual([]);
    expect(res.text).toBe("Done.");
  });

  it("reports Ollama's own error message", async () => {
    const provider = new OllamaProvider({ model: "qwen3:8b", fetchFn: fakeFetch(404, { error: "model 'qwen3:8b' not found" }).fn });
    await expect(provider.chat([], [], OPTIONS)).rejects.toThrow(/HTTP 404\): model 'qwen3:8b' not found/);
  });

  it("explains when Ollama is not running", async () => {
    const refused: FetchFn = () => Promise.reject(new TypeError("fetch failed"));
    const provider = new OllamaProvider({ model: "m", fetchFn: refused });
    await expect(provider.chat([], [], OPTIONS)).rejects.toThrow(LlmError);
    await expect(provider.chat([], [], OPTIONS)).rejects.toThrow(/Is it running\?/);
  });
});

describe("OllamaProvider.checkReady", () => {
  it("accepts a model with the tools capability", async () => {
    const show = { capabilities: ["completion", "tools", "thinking"] };
    const provider = new OllamaProvider({ model: "qwen3:8b", fetchFn: fakeFetch(200, show).fn });
    await expect(provider.checkReady()).resolves.toEqual({ capabilities: ["completion", "tools", "thinking"] });
  });

  it("says how to pull a missing model", async () => {
    const provider = new OllamaProvider({ model: "qwen3:8b", fetchFn: fakeFetch(404, { error: "model 'qwen3:8b' not found" }).fn });
    await expect(provider.checkReady()).rejects.toThrow("Model qwen3:8b is not pulled. Run: ollama pull qwen3:8b");
  });

  it("rejects a model that cannot call tools", async () => {
    const provider = new OllamaProvider({ model: "tiny", fetchFn: fakeFetch(200, { capabilities: ["completion"] }).fn });
    await expect(provider.checkReady()).rejects.toThrow(/does not support tool calling/);
  });
});
