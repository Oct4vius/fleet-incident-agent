import type { Alert } from "../scenario/schema.ts";

/**
 * Bump when anything the model reads changes: the system prompt, the first message, the reminder,
 * or a tool description. Recorded in every trace and result file.
 * v1: baseline. v2: evidence citation rules (prompt and submit_diagnosis).
 * v3: investigation order and a turns-left notice near the end.
 */
export const PROMPT_VERSION = "v3";

export function systemPrompt(maxTurns: number): string {
  return `You are an on-call incident triage agent for a warehouse robot fleet. You investigate one incident with read-only tools and report a diagnosis.

How to work:
1. Call get_incident first. It gives the current time, the services and their dependencies, which metrics exist for which target, and the runbook topics.
2. Start where the alert points. For a service alert: query_logs for that service around the alert time, and list_recent_deploys. For a robot alert: get_robot_status for that robot and query_logs for the service that reports robot telemetry.
3. Follow the evidence: look at a dependency, a deploy or another robot only when a log line, a metric or the dependency list points at it. Fetch metrics for the alerted target and for suspects, not for every service. Compare a robot with one healthy robot in the same zone.
4. Before deciding, check the evidence for and against the two most plausible causes.
5. A focused investigation takes about 4 to 8 tool calls. Then call submit_diagnosis exactly once. Never answer in plain text.
6. You may record the action you recommend with propose_action. Nothing you propose is executed by you.

Rules:
- Base every claim on tool results.
- Each evidence item cites exactly one thing you saw in a tool result, copied exactly: a log id (log-006), a deploy id (dep-102), a robot id (AMR-027), or the timestamp of a metric point (2026-03-10T14:10:00Z). Put one id per item, never two. Never cite a tool name, a metric name or a service name as ref. Set tool to the tool whose result showed it.
- Times are UTC in ISO 8601 with Z, for example 2026-03-10T14:05:00Z.
- If the data does not support any cause, use root_cause insufficient_evidence and set needs_human to true.
- confidence is the probability that your root_cause is right. Do not inflate it.
- You have at most ${maxTurns} turns. Several tool calls in one turn are allowed.`;
}

/** The first user message. Built from the alert only: never from the scenario id or title, which name the cause. */
export function alertMessage(alert: Alert): string {
  return `New alert. Incident ${alert.incident_id}, severity ${alert.severity}, fired at ${alert.fired_at}.
${alert.title}: ${alert.metric} on ${alert.target} is ${alert.observed} (threshold ${alert.threshold}).
${alert.description}

Investigate and submit your diagnosis.`;
}

/** Sent after a turn's tool results when few turns remain, so the model submits instead of running out. */
export const TURNS_LEFT_THRESHOLD = 3;
export function turnsLeftNotice(left: number): string {
  return `You have ${left} ${left === 1 ? "turn" : "turns"} left. If the evidence already points to a cause, call submit_diagnosis now.`;
}

export const NO_TOOL_CALL_REMINDER =
  "You replied without calling a tool. Finish by calling submit_diagnosis with your diagnosis. Do not reply in plain text.";
