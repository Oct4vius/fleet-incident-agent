import { describe, expect, it } from "vitest";
import { callFail, callOk } from "../test-support/tool-context.ts";

interface DeploysResult {
  total_matching: number;
  deploys: { id: string; service: string; summary: string }[];
}

describe("list_recent_deploys", () => {
  it("returns deploys since a time, newest first, for all services", async () => {
    const data = await callOk<DeploysResult>("list_recent_deploys", { service: null, since: "2025-12-31T00:00:00Z" });
    expect(data.deploys.map((d) => d.id)).toEqual(["dep-001", "dep-002"]);
    expect(data.deploys[0]).toMatchObject({ service: "api", summary: "Change timeout", author: "eng-01" });
  });

  it("filters by service and time", async () => {
    const data = await callOk<DeploysResult>("list_recent_deploys", { service: "db", since: "2026-01-01T00:00:00Z" });
    expect(data.total_matching).toBe(0);
  });

  it("explains an unknown service", async () => {
    const { error } = await callFail("list_recent_deploys", { service: "ghost", since: "2026-01-01T00:00:00Z" });
    expect(error).toMatch(/Unknown service "ghost"/);
  });

  it("rejects a timestamp without Z", async () => {
    const { failure, error } = await callFail("list_recent_deploys", { service: null, since: "2026-01-01 10:00" });
    expect(failure).toBe("invalid_arguments");
    expect(error).toMatch(/since/);
  });
});
