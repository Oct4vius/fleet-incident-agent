import { describe, expect, it } from "vitest";
import { callFail, callOk } from "../test-support/tool-context.ts";

describe("get_robot_status", () => {
  it("returns the full robot record", async () => {
    const data = await callOk("get_robot_status", { robot_id: "AMR-002" });
    expect(data).toEqual({
      id: "AMR-002",
      zone: "B",
      state: "error",
      battery_pct: 20,
      error_codes: ["E-MOT-101"],
      position: { x: 5, y: 5 },
      current_task: "T-1",
    });
  });

  it("points the model to list_robots for an unknown id", async () => {
    const { error } = await callFail("get_robot_status", { robot_id: "AMR-999" });
    expect(error).toMatch(/Use list_robots/);
  });
});

describe("list_robots", () => {
  it("lists every robot with a short summary", async () => {
    const data = await callOk<{ robots: object[]; total_matching: number }>("list_robots", { zone: null, state: null });
    expect(data.total_matching).toBe(2);
    expect(data.robots[0]).toEqual({ id: "AMR-001", zone: "A", state: "idle", battery_pct: 50, error_codes: [] });
  });

  it("filters by zone and state", async () => {
    const data = await callOk<{ robots: { id: string }[] }>("list_robots", { zone: "B", state: "error" });
    expect(data.robots.map((r) => r.id)).toEqual(["AMR-002"]);
  });

  it("rejects a state outside the enum", async () => {
    const { failure } = await callFail("list_robots", { zone: null, state: "broken" });
    expect(failure).toBe("invalid_arguments");
  });
});
