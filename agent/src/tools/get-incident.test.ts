import { describe, expect, it } from "vitest";
import { callFail, callOk } from "../test-support/tool-context.ts";

describe("get_incident", () => {
  it("returns the alert, the clock and a map of what can be queried", async () => {
    const data = await callOk("get_incident", { incident_id: "INC-0001" });
    expect(data).toMatchObject({
      now: "2026-01-01T12:00:00Z",
      alert: { incident_id: "INC-0001", target: "api", metric: "error_rate" },
      metrics_available: { api: ["error_rate", "latency_p95"], "AMR-001": ["battery"] },
      runbook_topics: ["high-error-rate"],
    });
    expect(data.services).toHaveLength(2);
  });

  it("explains an unknown incident id", async () => {
    const { failure, error } = await callFail("get_incident", { incident_id: "INC-9999" });
    expect(failure).toBe("tool_error");
    expect(error).toMatch(/Unknown incident "INC-9999"/);
  });
});
