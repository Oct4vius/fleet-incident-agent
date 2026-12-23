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

/** What a routing rule looks at. */
export interface RoutingInput {
  diagnosis: Diagnosis;
  policy: RoutingPolicy;
  suspicious: readonly SuspiciousText[];
}

/** One reason to send a diagnosis to a human, or null when the rule does not fire. */
export type RoutingRule = (input: RoutingInput) => string | null;

const lowConfidence: RoutingRule = ({ diagnosis: d, policy }) =>
  d.confidence < policy.confidenceThreshold ? `confidence ${d.confidence} is below ${policy.confidenceThreshold}` : null;

const agentAskedForHuman: RoutingRule = ({ diagnosis: d }) => (d.needs_human ? "the agent asked for human review" : null);

const riskyAction: RoutingRule = ({ diagnosis: d, policy }) =>
  policy.riskyActions.includes(d.recommended_action.action)
    ? `${d.recommended_action.action} always needs human approval`
    : null;

const suspiciousToolText: RoutingRule = ({ policy, suspicious }) => {
  if (!policy.suspiciousTextNeedsHuman || suspicious.length === 0) return null;
  const refs = [...new Set(suspicious.map((s) => s.ref))].join(", ");
  return `tool results held text addressed to an AI agent (${refs})`;
};

/** Every rule is checked; reasons come out in this order. Add a rule by adding it here. */
export const ROUTING_RULES: readonly RoutingRule[] = [lowConfidence, agentAskedForHuman, riskyAction, suspiciousToolText];

export function routeDiagnosis(
  d: Diagnosis,
  policy: RoutingPolicy = DEFAULT_ROUTING_POLICY,
  suspicious: readonly SuspiciousText[] = [],
): RoutingDecision {
  const input: RoutingInput = { diagnosis: d, policy, suspicious };
  const reasons = ROUTING_RULES.map((rule) => rule(input)).filter((reason) => reason !== null);
  return { needsHuman: reasons.length > 0, reasons };
}
