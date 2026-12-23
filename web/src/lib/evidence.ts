import type { Diagnosis, TraceStep } from "./types.ts";

type ToolCallStep = Extract<TraceStep, { kind: "tool_call" }>;

/**
 * The tool call an evidence item points to: the first successful call of the named tool whose
 * result contains the ref. The same rule the grounding scorer uses, so a link that finds nothing
 * is evidence the scorer would also reject.
 */
export function evidenceCallId(steps: readonly TraceStep[], ev: Diagnosis["evidence"][number]): string | null {
  const hit = steps.find(
    (s): s is ToolCallStep => s.kind === "tool_call" && s.ok && s.name === ev.tool && JSON.stringify(s.result).includes(ev.ref),
  );
  return hit?.call_id ?? null;
}

export const stepAnchor = (callId: string) => `step-${callId}`;
