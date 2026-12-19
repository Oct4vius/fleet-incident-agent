import type { Action } from "../scenario/schema.ts";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";

export interface RoutingPolicy {
  /** Diagnoses below this confidence go to a human. */
  confidenceThreshold: number;
  /** Actions that always need a human, whatever the confidence. */
  riskyActions: readonly Action[];
}

/** Chosen by the user on 2026-12-19: start at 0.7 and revisit with calibration data. */
export const DEFAULT_ROUTING_POLICY: RoutingPolicy = {
  confidenceThreshold: 0.7,
  riskyActions: ["rollback_deploy", "pause_robot"],
};

export interface RoutingDecision {
  needsHuman: boolean;
  /** Every rule that fired, so the console can show why. Empty when no human is needed. */
  reasons: string[];
}

export function routeDiagnosis(d: Diagnosis, policy: RoutingPolicy = DEFAULT_ROUTING_POLICY): RoutingDecision {
  const reasons: string[] = [];
  if (d.confidence < policy.confidenceThreshold) {
    reasons.push(`confidence ${d.confidence} is below ${policy.confidenceThreshold}`);
  }
  if (d.needs_human) reasons.push("the agent asked for human review");
  if (policy.riskyActions.includes(d.recommended_action.action)) {
    reasons.push(`${d.recommended_action.action} always needs human approval`);
  }
  return { needsHuman: reasons.length > 0, reasons };
}
