import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadScenarioById } from "../scenario/load.ts";
import type { IncidentDetail, IncidentSummary, ScenarioSummary } from "./api-types.ts";
import { buildApp } from "./app.ts";
import { percentile } from "../eval/run-stats.ts";
import { EvalStore } from "./evals.ts";
import { snapshotSource } from "../fleet/source.ts";
import { IncidentStore, type IncidentStoreOptions } from "./incidents.ts";

const DEMO_SCRIPT = fileURLToPath(new URL("../../fixtures/scripts/bad-deploy-01.demo.json", import.meta.url));
const RESULTS = fileURLToPath(new URL("../../../evals/results/", import.meta.url));

async function setup(options: IncidentStoreOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), "incidents-"));
  const incidents = new IncidentStore(dir, options);
  const scenario = await loadScenarioById("bad-deploy-01");
  const app = buildApp({
    incidents,
    evals: new EvalStore(RESULTS),
    scenarios: () => Promise.resolve([scenario]),
    recordings: () => Promise.resolve(new Set(["bad-deploy-01"])),
    providerFor: () => ScriptedProvider.fromFile(DEMO_SCRIPT),
    ollamaStatus: () => Promise.resolve({ reachable: false, model: "qwen3:8b", detail: "not running" }),
    fleet: options.fleet?.kind ?? "snapshot",
  });
  return { app, incidents, dir };
}

async function runOne(options: IncidentStoreOptions = {}) {
  const ctx = await setup(options);
  const res = await ctx.app.inject({ method: "POST", url: "/api/incidents", payload: { scenario_id: "bad-deploy-01", provider: "recorded" } });
  expect(res.statusCode).toBe(202);
  const { run_id } = res.json<{ run_id: string }>();
  await ctx.incidents.current;
  return { ...ctx, runId: run_id };
}

describe("the console API", () => {
  it("lists scenarios with the alert only, never the scenario title", async () => {
    const { app } = await setup();
    const body = (await app.inject("/api/scenarios")).json<ScenarioSummary[]>();
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ id: "bad-deploy-01", has_recording: true });
    expect(JSON.stringify(body)).not.toContain((await loadScenarioById("bad-deploy-01")).world.title);
  });

  it("runs an incident, stores its trace and lists it", async () => {
    const { app, runId, dir } = await runOne();
    const detail = (await app.inject(`/api/incidents/${runId}`)).json<IncidentDetail>();
    expect(detail.summary).toMatchObject({ status: "needs_human", root_cause: "bad_deploy", provider: "recorded", decision: null });
    expect(detail.trace?.run_id).toBe(runId);
    expect(detail.steps.length).toBeGreaterThan(0);
    const list = (await app.inject("/api/incidents")).json<IncidentSummary[]>();
    expect(list.map((i) => i.run_id)).toEqual([runId]);
    expect(JSON.parse(await readFile(join(dir, `${runId}.json`), "utf8"))).toMatchObject({ run_id: runId });
  });

  it("records one decision for a routed incident and executes nothing", async () => {
    const { app, runId } = await runOne();
    const url = `/api/incidents/${runId}/decision`;
    const first = await app.inject({ method: "POST", url, payload: { decision: "approved", note: "rollback looks right" } });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      decision: "approved",
      note: "rollback looks right",
      executed: false,
      execution: "No fleet simulator is connected, so the decision was recorded and nothing ran.",
    });
    const again = await app.inject({ method: "POST", url, payload: { decision: "rejected" } });
    expect(again.statusCode).toBe(409);
    expect((await app.inject(`/api/incidents/${runId}`)).json<IncidentDetail>().summary.decision).toBe("approved");
  });

  it("runs an approved action through the fleet source, and nothing when rejected", async () => {
    const calls: string[] = [];
    const fleet: NonNullable<IncidentStoreOptions["fleet"]> = {
      ...snapshotSource,
      kind: "simulator",
      execute: (scenario, action, target) => {
        calls.push(`${scenario.world.id} ${action} ${target}`);
        return Promise.resolve({ executed: true, detail: `did ${action}` });
      },
    };
    const { app, runId } = await runOne({ fleet });
    expect((await app.inject("/api/health")).json()).toMatchObject({ fleet: "simulator" });
    const res = await app.inject({ method: "POST", url: `/api/incidents/${runId}/decision`, payload: { decision: "approved" } });
    expect(res.json()).toMatchObject({ executed: true, execution: "did rollback_deploy" });
    expect(calls).toEqual(["bad-deploy-01 rollback_deploy task-dispatcher"]);

    const other = await runOne({ fleet });
    const rejected = await other.app.inject({ method: "POST", url: `/api/incidents/${other.runId}/decision`, payload: { decision: "rejected" } });
    expect(rejected.json()).toMatchObject({ executed: false, execution: null });
    expect(calls).toHaveLength(1);
  });

  it("rejects bad input and unknown ids", async () => {
    const { app } = await setup();
    expect((await app.inject({ method: "POST", url: "/api/incidents", payload: { scenario_id: "x", provider: "cloud" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/incidents", payload: { scenario_id: "nope", provider: "recorded" } })).statusCode).toBe(404);
    expect((await app.inject("/api/incidents/..%2F..%2Fsecret")).statusCode).toBe(404);
    expect((await app.inject("/api/evals/..%2Fpackage.json")).statusCode).toBe(404);
  });

  it("refuses a second run while one is going", async () => {
    const { app, incidents } = await setup();
    const payload = { scenario_id: "bad-deploy-01", provider: "recorded" };
    expect((await app.inject({ method: "POST", url: "/api/incidents", payload })).statusCode).toBe(202);
    expect((await app.inject({ method: "POST", url: "/api/incidents", payload })).statusCode).toBe(409);
    await incidents.current;
  });

  it("serves committed eval results and compares two of them", async () => {
    const { app } = await setup();
    const list = (await app.inject("/api/evals")).json<{ file: string }[]>();
    expect(list.length).toBeGreaterThanOrEqual(2);
    const [b, a] = list;
    const detail = await app.inject(`/api/evals/${a!.file}`);
    expect(detail.statusCode).toBe(200);
    const cmp = await app.inject(`/api/compare?a=${a!.file}&b=${b!.file}`);
    expect(cmp.json()).toMatchObject({ a: { file: a!.file }, b: { file: b!.file } });
  });

  it("marks an incident failed when the run crashed outside the loop", async () => {
    const { dir } = await setup();
    const store = new IncidentStore(dir);
    await writeFile(
      join(dir, "x.meta.json"),
      JSON.stringify({ run_id: "x", scenario_id: "s", alert: { incident_id: "INC-1", title: "t", severity: "low" }, provider: "ollama", model: "m", started_at: "2026-01-01T00:00:00Z", error: "boom" }),
    );
    expect((await store.get("x")).summary.status).toBe("failed");
  });
});

describe("percentile", () => {
  it("uses the nearest rank", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 50)).toBeNull();
  });
});
