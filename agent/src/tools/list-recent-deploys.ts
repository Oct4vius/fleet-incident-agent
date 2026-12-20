import * as z from "zod";
import { list, TimestampArg } from "./common.ts";
import { defineTool, fail, ok } from "./tool.ts";

export const MAX_DEPLOYS = 20;

export const listRecentDeploys = defineTool({
  name: "list_recent_deploys",
  kind: "read",
  description: `List deploys since a time, newest first, at most ${MAX_DEPLOYS}. Each deploy has an id (e.g. dep-102), the service, versions, author, time and a change summary.`,
  input: z.object({
    service: z.string().min(1).nullable().default(null).describe("Only deploys of this service, or null for all services."),
    since: TimestampArg("Earliest deploy time, inclusive"),
  }),
  async run({ service, since }, { fleet }) {
    if (service !== null) {
      const services = (await fleet.listServices()).map((s) => s.name);
      if (!services.includes(service)) return fail(`Unknown service "${service}". Services: ${list(services)}.`);
    }
    const matches = await fleet.listDeploys({ service, since });
    const shown = matches.slice(0, MAX_DEPLOYS);
    return ok({
      total_matching: matches.length,
      returned: shown.length,
      truncated: shown.length < matches.length,
      deploys: shown,
    });
  },
});
