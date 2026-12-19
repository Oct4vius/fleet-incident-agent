import { describe, expect, it } from "vitest";
import { callFail, callOk } from "../test-support/tool-context.ts";

describe("get_metrics", () => {
  it("returns the points inside the window, with unit and summary", async () => {
    const data = await callOk("get_metrics", { target: "api", metric: "error_rate", window: "30m" });
    expect(data).toEqual({
      target: "api",
      metric: "error_rate",
      unit: "ratio",
      window: "30m",
      from: "2026-01-01T11:30:00Z",
      to: "2026-01-01T12:00:00Z",
      truncated: false,
      points: [
        { ts: "2026-01-01T11:40:00Z", value: 0.1 },
        { ts: "2026-01-01T12:00:00Z", value: 0.2 },
      ],
      summary: { min: 0.1, max: 0.2, first: 0.1, last: 0.2 },
    });
  });

  it("widens with the window", async () => {
    const data = await callOk<{ points: unknown[] }>("get_metrics", { target: "api", metric: "error_rate", window: "2h" });
    expect(data.points).toHaveLength(4);
  });

  it("works for robots too", async () => {
    const data = await callOk("get_metrics", { target: "AMR-001", metric: "battery", window: "1h" });
    expect(data).toMatchObject({ unit: "pct", summary: { last: 50 } });
  });

  it("lists the metrics a target has when asked for one it lacks", async () => {
    const { error } = await callFail("get_metrics", { target: "api", metric: "cpu", window: "1h" });
    expect(error).toBe("No cpu metric for api. Metrics for api: error_rate, latency_p95.");
  });

  it("lists the targets when asked for one without metrics", async () => {
    const { error } = await callFail("get_metrics", { target: "ghost", metric: "cpu", window: "1h" });
    expect(error).toBe('No metrics for "ghost". Targets with metrics: api, db, AMR-001, AMR-002.');
  });

  it("rejects a window that is not offered", async () => {
    const { failure } = await callFail("get_metrics", { target: "api", metric: "error_rate", window: "5m" });
    expect(failure).toBe("invalid_arguments");
  });
});
