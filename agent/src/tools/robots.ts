import * as z from "zod";
import { RobotState } from "../scenario/schema.ts";
import { defineTool, fail, ok } from "./tool.ts";

export const MAX_ROBOTS = 50;

export const getRobotStatus = defineTool({
  name: "get_robot_status",
  kind: "read",
  description:
    "Get one robot's full status: zone, state, battery, error codes, grid position and current task.",
  input: z.object({
    robot_id: z.string().min(1).describe("Robot id, e.g. AMR-027."),
  }),
  async run({ robot_id }, { fleet }) {
    const robot = await fleet.getRobot(robot_id);
    if (!robot) return fail(`Unknown robot "${robot_id}". Use list_robots to see robot ids.`);
    return ok(robot);
  },
});

export const listRobots = defineTool({
  name: "list_robots",
  kind: "read",
  description: `List robots, optionally filtered by zone and state, at most ${MAX_ROBOTS}. Returns id, zone, state, battery and error codes for each.`,
  input: z.object({
    zone: z.string().regex(/^[A-Z]$/).nullable().default(null).describe("Zone letter, e.g. B, or null for all zones."),
    state: RobotState.nullable().default(null).describe("Only robots in this state, or null for any state."),
  }),
  async run({ zone, state }, { fleet }) {
    const matches = await fleet.listRobots({ zone, state });
    const shown = matches.slice(0, MAX_ROBOTS);
    return ok({
      total_matching: matches.length,
      returned: shown.length,
      truncated: shown.length < matches.length,
      robots: shown.map((r) => ({
        id: r.id,
        zone: r.zone,
        state: r.state,
        battery_pct: r.battery_pct,
        error_codes: r.error_codes,
      })),
    });
  },
});
