import { describe, expect, it } from "vitest";
import { minimalScenario } from "../test-support/minimal-scenario.ts";
import { callFail, callOk, contextFor } from "../test-support/tool-context.ts";
import { executeToolCall } from "./registry.ts";
import { MAX_LOG_LINES, MAX_LOG_MESSAGE_CHARS } from "./query-logs.ts";

const base = {
  service: "api",
  since: "2026-01-01T00:00:00Z",
  until: "2026-01-01T12:00:00Z",
  level: null,
  contains: null,
  limit: 50,
};

interface LogsResult {
  total_matching: number;
  returned: number;
  truncated: boolean;
  logs: { id: string; ts: string; level: string; message: string }[];
}

describe("query_logs", () => {
  it("returns matching lines, newest first, with ids", async () => {
    const data = await callOk<LogsResult>("query_logs", base);
    expect(data.logs.map((l) => l.id)).toEqual(["log-003", "log-002"]);
    expect(data).toMatchObject({ total_matching: 2, returned: 2, truncated: false });
  });

  it("applies level and contains filters", async () => {
    const data = await callOk<LogsResult>("query_logs", { ...base, level: "error", contains: "timeout" });
    expect(data.logs.map((l) => l.id)).toEqual(["log-003"]);
  });

  it("caps the number of lines and says it truncated", async () => {
    const raw = minimalScenario();
    raw.logs = Array.from({ length: 70 }, (_, i) => ({
      id: `log-${String(i + 1).padStart(3, "0")}`,
      ts: new Date(Date.parse("2026-01-01T10:00:00Z") + i * 60_000).toISOString().replace(".000Z", "Z"),
      service: "api",
      level: "info" as const,
      message: `line ${i + 1}`,
    }));
    raw.expected.key_evidence = ["log-001"];
    const data = await callOk<LogsResult>("query_logs", { ...base, limit: MAX_LOG_LINES }, contextFor(raw));
    expect(data).toMatchObject({ total_matching: 70, returned: MAX_LOG_LINES, truncated: true });
    expect(data.logs[0]!.id).toBe("log-070");
  });

  it("cuts very long messages", async () => {
    const raw = minimalScenario();
    raw.logs[2]!.message = "x".repeat(1000);
    const data = await callOk<LogsResult>("query_logs", base, contextFor(raw));
    const message = data.logs[0]!.message;
    expect(message.length).toBeLessThan(MAX_LOG_MESSAGE_CHARS + 40);
    expect(message).toMatch(/…\[truncated 700 chars\]$/);
  });

  it("rejects a limit above the cap through schema validation", async () => {
    const { failure, error } = await callFail("query_logs", { ...base, limit: 500 });
    expect(failure).toBe("invalid_arguments");
    expect(error).toMatch(/limit/);
  });

  it("fills an omitted nullable field with null and reports it", async () => {
    const withoutLevel: Record<string, unknown> = { ...base };
    delete withoutLevel.level;
    const call = await executeToolCall("query_logs", withoutLevel, contextFor());
    expect(call.failure).toBeNull();
    expect(call.normalized).toEqual(["filled missing level with null"]);
  });

  it("explains an unknown service and lists the real ones", async () => {
    const { error } = await callFail("query_logs", { ...base, service: "apii" });
    expect(error).toBe('Unknown service "apii". Services: api, db.');
  });

  it("explains a reversed time range", async () => {
    const { error } = await callFail("query_logs", { ...base, since: base.until, until: base.since });
    expect(error).toMatch(/is after until/);
  });
});
