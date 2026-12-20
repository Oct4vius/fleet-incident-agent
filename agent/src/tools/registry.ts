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
  /**
   * What validation fixed instead of rejecting: omitted nullable fields filled with null,
   * unknown keys dropped. Empty when the model's arguments were exactly right.
   */
  normalized: string[];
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
    return { name, kind: null, args: rawArgs, result: { ok: false, error }, failure: "unknown_tool", normalized: [] };
  }

  const args = typeof rawArgs === "string" ? parseJsonOrKeep(rawArgs) : rawArgs;
  const parsed = tool.input.safeParse(args);
  if (!parsed.success) {
    const error = `Invalid arguments for ${name}:\n${z.prettifyError(parsed.error)}`;
    return { name, kind: tool.kind, args, result: { ok: false, error }, failure: "invalid_arguments", normalized: [] };
  }

  const normalized = describeNormalization(args, parsed.data);
  try {
    const result = await tool.run(parsed.data, ctx);
    return { name, kind: tool.kind, args: parsed.data, result, failure: result.ok ? null : "tool_error", normalized };
  } catch (err) {
    const error = `Tool ${name} failed: ${err instanceof Error ? err.message : String(err)}`;
    return { name, kind: tool.kind, args: parsed.data, result: { ok: false, error }, failure: "tool_crashed", normalized };
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Compare what the model sent with what validation produced. */
export function describeNormalization(raw: unknown, parsed: unknown, path = ""): string[] {
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    return raw.flatMap((item, i) => describeNormalization(item, parsed[i], `${path}[${i}]`));
  }
  if (!isRecord(raw) || !isRecord(parsed)) return [];
  const at = (key: string) => (path ? `${path}.${key}` : key);
  const out: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in parsed)) out.push(`dropped unknown key ${at(key)}`);
    else out.push(...describeNormalization(value, parsed[key], at(key)));
  }
  for (const key of Object.keys(parsed)) {
    if (!(key in raw)) out.push(`filled missing ${at(key)} with ${JSON.stringify(parsed[key])}`);
  }
  return out;
}

/** Some models send arguments as a JSON string instead of an object. Accept both. */
function parseJsonOrKeep(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
