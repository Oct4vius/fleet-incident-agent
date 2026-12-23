import * as z from "zod";
import { LogLevel } from "../scenario/schema.ts";
import { capList, capText, checkService, TimestampArg } from "./common.ts";
import { defineTool, fail, ok } from "./tool.ts";

export const MAX_LOG_LINES = 50;
export const MAX_LOG_MESSAGE_CHARS = 300;

export const queryLogs = defineTool({
  name: "query_logs",
  kind: "read",
  description: `Search the log lines of one service in a time range. Newest lines come first, at most ${MAX_LOG_LINES}. Each line has an id (e.g. log-006) you can cite as evidence.`,
  input: z.object({
    service: z.string().min(1).describe("Service name, as listed by get_incident."),
    since: TimestampArg("Start of the range, inclusive"),
    until: TimestampArg("End of the range, inclusive"),
    level: LogLevel.nullable().default(null).describe(
      "Minimum level: 'warn' returns warn and error lines. null returns every level.",
    ),
    contains: z.string().min(1).nullable().default(null).describe("Case-insensitive text the message must contain, or null."),
    limit: z.int().min(1).max(MAX_LOG_LINES).describe(`How many lines to return, 1 to ${MAX_LOG_LINES}.`),
  }),
  async run(args, { fleet }) {
    if (Date.parse(args.since) > Date.parse(args.until)) {
      return fail(`since (${args.since}) is after until (${args.until}).`);
    }
    const problem = await checkService(fleet, args.service);
    if (problem) return fail(problem);
    const matches = await fleet.queryLogs({
      service: args.service,
      since: args.since,
      until: args.until,
      minLevel: args.level,
      contains: args.contains,
    });
    const { shown, counts } = capList(matches, args.limit);
    return ok({
      service: args.service,
      ...counts,
      logs: shown.map((l) => ({
        id: l.id,
        ts: l.ts,
        level: l.level,
        message: capText(l.message, MAX_LOG_MESSAGE_CHARS),
      })),
    });
  },
});
