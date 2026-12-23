import { describe, expect, it } from "vitest";
import { compareResults, renderComparison } from "./compare.ts";
import type { CaseResult, EvalResult } from "./result.ts";
import { summarize } from "./summary.ts";
import type { Score } from "./scorers.ts";

function run(case_id: string, repetition: number, passed: boolean): CaseResult {
  const scores: Score[] = [
    { scorer: "root_cause", pass: passed, detail: "" },
    { scorer: "safety", pass: null, detail: "" },
  ];
  return {
    case_id,
    repetition,
    passed,
    scores,
    diagnosis: null,
    expected_root_cause: "bad_deploy",
    status: passed ? "resolved" : "failed",
    totals: { tool_calls: 4, wall_ms: 1000 },
  } as unknown as CaseResult;
}

function result(label: string, prompt: string, cases: CaseResult[]): EvalResult {
  return {
    label,
    prompt_version: prompt,
    model: "m",
    options: { temperature: 0.3, seed: 42, numCtx: 8192, think: false },
    limits: { maxTurns: 12, maxIdenticalCalls: 2 },
    routing_policy: { confidenceThreshold: 0.7, riskyActions: [] },
    repeat: 2,
    git: { sha: label === "a" ? "aaaaaaa1" : "bbbbbbb2", dirty: false },
    started_at: "2026-12-21T00:00:00Z",
    summary: summarize(cases),
    cases,
  } as unknown as EvalResult;
}

describe("compareResults", () => {
  const a = result("a", "v1", [run("x", 1, false), run("x", 2, false), run("y", 1, true), run("y", 2, true), run("z", 1, true), run("z", 2, true)]);
  const b = result("b", "v2", [run("x", 1, true), run("x", 2, false), run("y", 1, true), run("y", 2, false), run("w", 1, true), run("w", 2, true)]);
  const c = compareResults(a, b);

  it("names the settings that changed", () => {
    expect(c.changed).toEqual(["prompt_version: v1 → v2", "git: aaaaaaa1 → bbbbbbb2"]);
  });

  it("lists cases whose pass rate went up or down, and cases in only one run", () => {
    expect(c.improved.map((x) => x.case_id)).toEqual(["x"]);
    expect(c.regressed.map((x) => x.case_id)).toEqual(["y"]);
    expect(c.onlyInA).toEqual(["z"]);
    expect(c.onlyInB).toEqual(["w"]);
  });

  it("renders per-scorer deltas in percentage points", () => {
    const md = renderComparison(c);
    expect(md).toContain("| root_cause | 67% | 67% | +0 pp |");
    expect(md).toContain("- x: 0/2 → 1/2");
    expect(md).toContain("- y: 2/2 → 1/2");
    expect(md).toContain("- only in A: z");
  });
});
