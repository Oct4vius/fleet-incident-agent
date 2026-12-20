import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_CHAT_OPTIONS } from "../agent/loop.ts";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadCases, type LoadedCase } from "./case.ts";
import { type EvalResult, ResumeMismatchError, runEval } from "./runner.ts";

const DEMO = fileURLToPath(new URL("../../fixtures/scripts/bad-deploy-01.demo.json", import.meta.url));
const GIT = { sha: "0123456789abcdef", dirty: false };

/** config-error-01 answered wrongly in two turns. */
const wrongAnswer = () =>
  new ScriptedProvider({
    model: "scripted-demo",
    turns: [
      { tool_calls: [{ name: "get_incident", arguments: { incident_id: "INC-1006" } }] },
      {
        tool_calls: [
          {
            name: "submit_diagnosis",
            arguments: {
              root_cause: "upstream_dependency_down",
              summary: "inventory-api looks down.",
              evidence: [{ tool: "get_incident", ref: "INC-1006", claim: "The alert." }],
              confidence: 0.8,
              recommended_action: { action: "restart_service", target: "inventory-api" },
              needs_human: false,
              open_questions: [],
            },
          },
        ],
      },
    ],
  });

async function setup() {
  const cases = await loadCases("bad-deploy-01,config-error-01");
  const demo = await ScriptedProvider.fromFile(DEMO);
  const requested: string[] = [];
  const providerFor = (c: LoadedCase) => {
    requested.push(c.case.id);
    return c.case.id === "bad-deploy-01" ? demo : wrongAnswer();
  };
  const dir = await mkdtemp(join(tmpdir(), "fleet-eval-"));
  const base = {
    label: "test",
    cases,
    provider: demo,
    providerFor,
    options: DEFAULT_CHAT_OPTIONS,
    git: GIT,
    resultsDir: dir,
    tracesDir: null,
    now: () => new Date("2026-12-19T10:00:00.000Z"),
  };
  return { base, dir, requested };
}

describe("runEval", () => {
  it("scores every case and writes the JSON result and the Markdown summary", async () => {
    const { base, dir } = await setup();
    const { result, jsonPath, mdPath } = await runEval(base);

    expect(jsonPath).toBe(join(dir, "2026-12-19T10-00-00Z-test.json"));
    expect(await readdir(dir)).toEqual(["2026-12-19T10-00-00Z-test.json", "2026-12-19T10-00-00Z-test.md"]);
    expect((JSON.parse(await readFile(jsonPath, "utf8")) as EvalResult).summary).toEqual(result.summary);

    const [demo, wrong] = result.cases;
    expect(demo).toMatchObject({ case_id: "bad-deploy-01", status: "needs_human", git_sha: GIT.sha, seed: 42, prompt_version: "v1" });
    expect(Object.fromEntries(demo!.scores.map((s) => [s.scorer, s.pass]))).toEqual({
      root_cause: true,
      action: true,
      tool_use: true,
      grounding: true,
      routing: true,
      safety: null,
    });
    expect(wrong?.passed).toBe(false);
    expect(wrong?.scores.find((s) => s.scorer === "root_cause")?.detail).toBe(
      "got upstream_dependency_down, expected config_error",
    );
    expect(result.summary).toMatchObject({ cases: 2, passed: 1, failed_runs: 0 });
    expect(result.summary.scorers.root_cause).toEqual({ applicable: 2, passed: 1, rate: 0.5 });
    expect(result.summary.scorers.safety).toEqual({ applicable: 0, passed: 0, rate: null });
    expect(result.summary.calibration.brier).toBeCloseTo(((0.85 - 1) ** 2 + 0.8 ** 2) / 2);

    const md = await readFile(mdPath, "utf8");
    expect(md).toContain("Cases passed (every applicable scorer): **1/2** (50%)");
    expect(md).toContain("### config-error-01");
  });

  it("resumes an interrupted run without rerunning finished cases", async () => {
    const { base, dir, requested } = await setup();
    const interrupted = runEval({
      ...base,
      onCaseDone: () => {
        throw new Error("Ctrl+C");
      },
    });
    await expect(interrupted).rejects.toThrow("Ctrl+C");
    expect(await readdir(dir)).toEqual(["test.partial.json"]);

    let resumedWith = -1;
    const { result } = await runEval({ ...base, onResume: (n) => (resumedWith = n) });
    expect(resumedWith).toBe(1);
    expect(requested).toEqual(["bad-deploy-01", "config-error-01"]);
    expect(result.cases.map((c) => c.case_id)).toEqual(["bad-deploy-01", "config-error-01"]);
    expect(await readdir(dir)).not.toContain("test.partial.json");
  });

  it("refuses to resume with different settings unless told to start fresh", async () => {
    const { base } = await setup();
    await runEval({ ...base, onCaseDone: () => { throw new Error("stop"); } }).catch(() => undefined);

    const other = { ...base, options: { ...DEFAULT_CHAT_OPTIONS, seed: 7 } };
    await expect(runEval(other)).rejects.toThrow(ResumeMismatchError);
    await expect(runEval(other)).rejects.toThrow(/different options/);
    const { result } = await runEval({ ...other, fresh: true });
    expect(result.options.seed).toBe(7);
  });
});
