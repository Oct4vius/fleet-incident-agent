import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runIncident } from "../agent/loop.ts";
import { FixtureData } from "../fleet/fixture-data.ts";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadScenarioById } from "../scenario/load.ts";
import { pickRecordedRun, traceToScript } from "./recording.ts";
import type { CaseResult } from "./result.ts";

const DEMO = fileURLToPath(new URL("../../fixtures/scripts/bad-deploy-01.demo.json", import.meta.url));

const run = (repetition: number, passed: boolean, diagnosed: boolean, trace: string | null = `traces/${repetition}.json`) =>
  ({ repetition, passed, diagnosis: diagnosed ? {} : null, trace_file: trace }) as unknown as CaseResult;

describe("pickRecordedRun", () => {
  it("prefers the first passing run, then the first with a diagnosis", () => {
    expect(pickRecordedRun([run(2, true, true), run(1, false, true), run(3, true, true)])?.repetition).toBe(2);
    expect(pickRecordedRun([run(2, false, true), run(1, false, false)])?.repetition).toBe(2);
    expect(pickRecordedRun([run(1, true, true, null), run(2, false, false)])).toBeNull();
  });
});

describe("traceToScript", () => {
  it("replays a run to the same diagnosis", async () => {
    const { world } = await loadScenarioById("bad-deploy-01");
    const config = { fleet: new FixtureData(world), scenarioId: "bad-deploy-01", incidentId: world.alert.incident_id };
    const original = await runIncident({
      ...config,
      provider: await ScriptedProvider.fromFile(DEMO),
    });
    const script = traceToScript(original, "test");
    expect(script.source).toBe("test");
    const replay = await runIncident({ ...config, provider: new ScriptedProvider(script) });
    expect(replay.status).toBe(original.status);
    expect(replay.diagnosis).toEqual(original.diagnosis);
    expect(replay.steps.filter((s) => s.kind === "tool_call").map((s) => s.result)).toEqual(
      original.steps.filter((s) => s.kind === "tool_call").map((s) => s.result),
    );
  });
});
