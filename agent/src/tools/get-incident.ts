import * as z from "zod";
import { defineTool, fail, ok } from "./tool.ts";

export const getIncident = defineTool({
  name: "get_incident",
  kind: "read",
  description:
    "Get the alert for an incident, the current time, every service with its dependencies, which metrics exist for which target, and the runbook topics. Call this first.",
  input: z.strictObject({
    incident_id: z.string().min(1).describe("Incident id from the alert, e.g. INC-1001."),
  }),
  async run({ incident_id }, { fleet }) {
    const alert = await fleet.getIncident(incident_id);
    if (!alert) return fail(`Unknown incident "${incident_id}". Use the incident id given in the alert.`);
    return ok({
      now: await fleet.now(),
      alert,
      services: await fleet.listServices(),
      metrics_available: await fleet.listMetricTargets(),
      runbook_topics: await fleet.listRunbookTopics(),
    });
  },
});
