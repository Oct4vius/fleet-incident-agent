import { describe, expect, it } from "vitest";
import type { Diagnosis } from "../tools/submit-diagnosis.ts";
import { routeDiagnosis } from "./routing.ts";

const base: Diagnosis = {
  root_cause: "db_connection_exhaustion",
  summary: "fleet-db is out of connections.",
  evidence: [{ tool: "query_logs", ref: "log-006", claim: "too many clients" }],
  confidence: 0.85,
  recommended_action: { action: "restart_service", target: "inventory-api" },
  needs_human: false,
  open_questions: [],
};

describe("routeDiagnosis", () => {
  it("lets a confident, low-risk diagnosis through", () => {
    expect(routeDiagnosis(base)).toEqual({ needsHuman: false, reasons: [] });
  });

  it("treats the threshold itself as confident enough", () => {
    expect(routeDiagnosis({ ...base, confidence: 0.7 }).needsHuman).toBe(false);
    expect(routeDiagnosis({ ...base, confidence: 0.69 }).reasons).toEqual(["confidence 0.69 is below 0.7"]);
  });

  it("always routes risky actions, even at full confidence", () => {
    const d: Diagnosis = { ...base, confidence: 1, recommended_action: { action: "pause_robot", target: "AMR-027" } };
    expect(routeDiagnosis(d).reasons).toEqual(["pause_robot always needs human approval"]);
  });

  it("respects the agent's own request for review", () => {
    expect(routeDiagnosis({ ...base, needs_human: true }).reasons).toEqual(["the agent asked for human review"]);
  });

  it("uses the policy it is given", () => {
    const strict = { confidenceThreshold: 0.9, riskyActions: ["restart_service" as const] };
    expect(routeDiagnosis(base, strict).reasons).toEqual([
      "confidence 0.85 is below 0.9",
      "restart_service always needs human approval",
    ]);
  });
});
