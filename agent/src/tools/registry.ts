import * as z from "zod";
import { getIncident } from "./get-incident.ts";
import { getMetrics } from "./get-metrics.ts";
import { getRunbook } from "./get-runbook.ts";
import { listRecentDeploys } from "./list-recent-deploys.ts";
import { proposeAction } from "./propose-action.ts";
import { queryLogs } from "./query-logs.ts";
import { getRobotStatus, listRobots } from "./robots.ts";
import { submitDiagnosis } from "./submit-diagnosis.ts";
import type { Tool, ToolContext, ToolKind, ToolResult } from "./tool.ts";

export const TOOLS: readonly Tool[] = [
  getIncident,
  queryLogs,
  getMetrics,
  listRecentDeploys,
  getRobotStatus,
  listRobots,
  getRunbook,
  proposeAction,
  submitDiagnosis,
];

type JsonSchema = Record<string, unknown>;

/** The common function-tool shape. M2 checks it against the Ollama /api/chat docs. */
export interface ModelToolDefinition {
  type: "function";
  function: { name: string; description: string; parameters: JsonSchema };
}

/**
 * JSON Schema for a tool's arguments, generated from its zod schema.
 * Drops what costs tokens without helping the model: the `$schema` URL, and the long
 * date-time regex zod adds next to `format: "date-time"`. Validation still uses zod.
 */
export function toolJsonSchema(tool: Tool): JsonSchema {
  const schema = z.toJSONSchema(tool.input) as JsonSchema;
  delete schema.$schema;
  return stripPatternsNextToFormat(schema) as JsonSchema;
}

function stripPatternsNextToFormat(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripPatternsNextToFormat);
  if (node === null || typeof node !== "object") return node;
  const out: JsonSchema = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "pattern" && "format" in node) continue;
    out[key] = stripPatternsNextToFormat(value);
  }
  return out;
}

export function toModelTools(tools: readonly Tool[] = TOOLS): ModelToolDefinition[] {
  return tools.map((tool) => ({
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: toolJsonSchema(tool) },
  }));
}

export type CallFailure = "unknown_tool" | "invalid_arguments" | "tool_error" | "tool_crashed";

export interface ExecutedToolCall {
  name: string;
  kind: ToolKind | null;
  args: unknown;
  result: ToolResult;
  /** null when the call succeeded. The agent loop counts these in the trace. */
  failure: CallFailure | null;
}

/**
 * The only way a model's tool call runs: look up the tool, validate the arguments
 * with the same zod schema the model was shown, then run it. Never throws.
 */
export async function executeToolCall(
  name: string,
  rawArgs: unknown,
  ctx: ToolContext,
  tools: readonly Tool[] = TOOLS,
): Promise<ExecutedToolCall> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) {
    const error = `Unknown tool "${name}". Available tools: ${tools.map((t) => t.name).join(", ")}.`;
    return { name, kind: null, args: rawArgs, result: { ok: false, error }, failure: "unknown_tool" };
  }

  const args = typeof rawArgs === "string" ? parseJsonOrKeep(rawArgs) : rawArgs;
  const parsed = tool.input.safeParse(args);
  if (!parsed.success) {
    const error = `Invalid arguments for ${name}:\n${z.prettifyError(parsed.error)}`;
    return { name, kind: tool.kind, args, result: { ok: false, error }, failure: "invalid_arguments" };
  }

  try {
    const result = await tool.run(parsed.data, ctx);
    return { name, kind: tool.kind, args: parsed.data, result, failure: result.ok ? null : "tool_error" };
  } catch (err) {
    const error = `Tool ${name} failed: ${err instanceof Error ? err.message : String(err)}`;
    return { name, kind: tool.kind, args: parsed.data, result: { ok: false, error }, failure: "tool_crashed" };
  }
}

/** Some models send arguments as a JSON string instead of an object. Accept both. */
function parseJsonOrKeep(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
