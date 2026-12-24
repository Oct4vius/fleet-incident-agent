import { describe, expect, it } from "vitest";
import { SimClient, SimError } from "./sim-client.ts";

const robot = { id: "AMR-001", zone: "A", state: "idle", battery_pct: 80, error_codes: [], position: { x: 1, y: 1 }, current_task: null };

/** A fetch that answers from a table of "METHOD path" -> [status, body], and records the requests. */
function fakeFetch(table: Record<string, [number, unknown]>) {
  const calls: string[] = [];
  const f: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const key = `${init?.method ?? "GET"} ${url.pathname}${url.search}`;
    calls.push(key);
    const [status, body] = table[key] ?? [404, { error: "not found" }];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  };
  return { fetch: f, calls };
}

describe("SimClient", () => {
  it("builds robot queries and validates answers", async () => {
    const { fetch, calls } = fakeFetch({ "GET /robots?zone=A&state=idle": [200, { robots: [robot] }] });
    const sim = new SimClient("http://sim:8090/", { fetch });
    expect(await sim.robots({ zone: "A", state: "idle" })).toEqual([robot]);
    expect(calls).toEqual(["GET /robots?zone=A&state=idle"]);
  });

  it("returns undefined for an unknown robot, but an error for anything else", async () => {
    const { fetch } = fakeFetch({ "POST /robots/AMR-001/pause": [409, { error: "robot AMR-001 is offline" }] });
    const sim = new SimClient("http://sim:8090", { fetch });
    expect(await sim.robot("AMR-404")).toBeUndefined();
    expect(await sim.telemetry("task-dispatcher")).toBeUndefined();
    await expect(sim.pause("AMR-001")).rejects.toThrow(/is offline/);
    await expect(sim.pause("AMR-001")).rejects.toBeInstanceOf(SimError);
  });

  it("refuses an answer that does not match the agent's schemas", async () => {
    const { fetch } = fakeFetch({ "GET /robots/AMR-001": [200, { ...robot, state: "dancing" }] });
    await expect(new SimClient("http://sim:8090", { fetch }).robot("AMR-001")).rejects.toThrow();
  });

  it("says so when the simulator does not answer", async () => {
    const down = (() => Promise.reject(new TypeError("fetch failed"))) as typeof fetch;
    const err = await new SimClient("http://sim:8090", { fetch: down }).health().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SimError);
    expect((err as SimError).status).toBeNull();
    expect((err as SimError).message).toMatch(/did not answer GET \/healthz/);
  });
});
