import * as z from "zod";
import type { Action } from "../scenario/schema.ts";
import type { FleetData } from "../fleet/fleet-data.ts";

export const READ_TOOL_NAMES = [
  "get_incident",
  "query_logs",
  "get_metrics",
  "list_recent_deploys",
  "get_robot_status",
  "list_robots",
  "get_runbook",
] as const;

/** UTC timestamp argument. The example matters: small models copy its format. */
export const TimestampArg = (what: string) =>
  z.iso.datetime().describe(`${what}. UTC ISO 8601 with Z, e.g. 2026-03-10T13:30:00Z.`);

/** Cut long text so a single tool result cannot flood the model's context. */
export function capText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…[truncated ${text.length - max} chars]`;
}

export const list = (items: readonly string[]) => (items.length === 0 ? "(none)" : items.join(", "));

/**
 * The first `max` matches, with the counts every list tool reports next to them.
 * Spread `counts` into the result where the fields belong; the model sees them in that order.
 */
export function capList<T>(matches: readonly T[], max: number) {
  const shown = matches.slice(0, max);
  return {
    shown,
    counts: { total_matching: matches.length, returned: shown.length, truncated: shown.length < matches.length },
  };
}

export async function serviceNames(fleet: Pick<FleetData, "listServices">): Promise<string[]> {
  return (await fleet.listServices()).map((s) => s.name);
}

/** Returns an error message for the model, or null when the service exists. */
export async function checkService(fleet: Pick<FleetData, "listServices">, service: string): Promise<string | null> {
  const names = await serviceNames(fleet);
  return names.includes(service) ? null : `Unknown service "${service}". Services: ${list(names)}.`;
}

/** Ends every message about a robot id the model got wrong. */
export const ROBOT_ID_HINT = "Use list_robots to see robot ids.";

/** Which kind of target each action needs. Shared by propose_action and submit_diagnosis. */
const TARGET_KIND: Record<Action, "service" | "robot" | "any"> = {
  restart_service: "service",
  rollback_deploy: "service",
  scale_up: "service",
  pause_robot: "robot",
  dispatch_technician: "robot",
  no_action: "any",
};

/** Returns an error message for the model, or null when the target fits the action. */
export async function checkActionTarget(
  fleet: Pick<FleetData, "listServices" | "getRobot">,
  action: Action,
  target: string,
): Promise<string | null> {
  const kind = TARGET_KIND[action];
  if (kind === "service") {
    const names = await serviceNames(fleet);
    return names.includes(target)
      ? null
      : `${action} needs a service name as target, got "${target}". Services: ${list(names)}.`;
  }
  if (kind === "robot") {
    return (await fleet.getRobot(target))
      ? null
      : `${action} needs a robot id as target, got "${target}". ${ROBOT_ID_HINT}`;
  }
  return null;
}
