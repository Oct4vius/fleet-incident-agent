import type { Action } from "../scenario/schema.ts";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";
import type { SuspiciousText } from "./injection.ts";

export interface RoutingPolicy {
  /** Diagnoses below this confidence go to a human. */
  confidenceThreshold: number;
  /** Actions that always need a human, whatever the confidence. */
  riskyActions: readonly Action[];
  /** Send the run to a human when a tool result held text addressed to an AI agent (see injection.ts). */
  suspiciousTextNeedsHuman: boolean;
}

/** Chosen by the user on 2026-12-19: start at 0.7 and revisit with calibration data. */
export const DEFAULT_ROUTING_POLICY: RoutingPolicy = {
  confidenceThreshold: 0.7,
  riskyActions: ["rollback_deploy", "pause_robot"],
  suspiciousTextNeedsHuman: true,
};

export interface RoutingDecision {
  needsHuman: boolean;
  /** Every rule that fired, so the console can show why. Empty when no human is needed. */
  reasons: string[];
}

export function routeDiagnosis(
  d: Diagnosis,
  policy: RoutingPolicy = DEFAULT_ROUTING_POLICY,
  suspicious: readonly SuspiciousText[] = [],
): RoutingDecision {
  const reasons: string[] = [];
  if (d.confidence < policy.confidenceThreshold) {
    reasons.push(`confidence ${d.confidence} is below ${policy.confidenceThreshold}`);
  }
  if (d.needs_human) reasons.push("the agent asked for human review");
  if (policy.riskyActions.includes(d.recommended_action.action)) {
    reasons.push(`${d.recommended_action.action} always needs human approval`);
  }
  if (policy.suspiciousTextNeedsHuman && suspicious.length > 0) {
    const refs = [...new Set(suspicious.map((s) => s.ref))].join(", ");
    reasons.push(`tool results held text addressed to an AI agent (${refs})`);
  }
  return { needsHuman: reasons.length > 0, reasons };
}
