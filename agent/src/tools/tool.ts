import type * as z from "zod";
import type { FleetData } from "../fleet/fleet-data.ts";

/**
 * read:     investigates; no side effects.
 * proposal: records an intention; executes nothing.
 * final:    ends the run.
 */
export type ToolKind = "read" | "proposal" | "final";

export interface ToolContext {
  fleet: FleetData;
}

/**
 * Tools never throw for problems the model caused (unknown id, bad time range).
 * They return { ok: false, error } with a message written for the model, so it can correct itself.
 */
export type ToolResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

export interface Tool<S extends z.ZodType = z.ZodType, T = unknown> {
  name: string;
  /** Sent to the model. Part of the prompt: keep it short, concrete and honest about limits. */
  description: string;
  kind: ToolKind;
  /** Single source of truth: generates the JSON Schema for the model and validates every call. */
  input: S;
  // Method syntax on purpose: it lets tools with different inputs live in one list.
  run(args: z.output<S>, ctx: ToolContext): Promise<ToolResult<T>>;
}

export function defineTool<S extends z.ZodType, T>(tool: Tool<S, T>): Tool<S, T> {
  return tool;
}

export const ok = <T>(data: T): ToolResult<T> => ({ ok: true, data });
export const fail = (error: string): ToolResult<never> => ({ ok: false, error });
