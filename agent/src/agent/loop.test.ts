import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FixtureData } from "../fleet/fixture-data.ts";
import { ScriptedProvider, type ScriptedTurn } from "../llm/scripted-provider.ts";
import { loadScenarioById } from "../scenario/load.ts";
import { contextFor } from "../test-support/tool-context.ts";
import { runIncident } from "./loop.ts";
import { NO_TOOL_CALL_REMINDER, turnsLeftNotice } from "./prompt.ts";

const INCIDENT = { tool_calls: [{ name: "get_incident", arguments: { incident_id: "INC-0001" } }] };
const LOGS = {
  tool_calls: [
    {
      name: "query_logs",
      arguments: {
        service: "api",
        since: "2026-01-01T11:00:00Z",
        until: "2026-01-01T12:00:00Z",
        level: "warn",
        contains: null,
        limit: 20,
      },
    },
  ],
};
const DIAGNOSIS = {
  root_cause: "bad_deploy",
  summary: "dep-001 changed the timeout; requests time out since.",
  evidence: [{ tool: "query_logs", ref: "log-003", claim: "Timeouts after the deploy." }],
  confidence: 0.9,
  recommended_action: { action: "restart_service", target: "api" },
  needs_human: false,
  open_questions: [],
};
const SUBMIT = { tool_calls: [{ name: "submit_diagnosis", arguments: DIAGNOSIS }] };

function run(turns: ScriptedTurn[], maxTurns = 12) {
  const provider = new ScriptedProvider({ model: "scripted-test", turns });
  const trace = runIncident({
    provider,
    fleet: contextFor().fleet,
    scenarioId: "test-01",
    incidentId: "INC-0001",
    limits: { maxTurns, maxIdenticalCalls: 2 },
  });
  return { provider, trace };
}

describe("runIncident", () => {
  it("investigates, submits, and records every step", async () => {
    const { trace } = run([
      { ...INCIDENT, usage: { input_tokens: 1000, output_tokens: 20 }, latency_ms: 500 },
      { ...LOGS, usage: { input_tokens: 1500, output_tokens: 40 }, latency_ms: 700 },
      { ...SUBMIT, usage: { input_tokens: 2000, output_tokens: 120 }, latency_ms: 900 },
    ]);
    const t = await trace;
    expect(t.status).toBe("resolved");
    expect(t.failure_reason).toBeNull();
    expect(t.diagnosis?.root_cause).toBe("bad_deploy");
    expect(t.routing).toEqual({ needsHuman: false, reasons: [] });
    expect(t.steps.map((s) => s.kind)).toEqual([
      "model_turn",
      "tool_call",
      "model_turn",
      "tool_call",
      "model_turn",
      "tool_call",
    ]);
    expect(t.totals).toMatchObject({
      turns: 3,
      tool_calls: 3,
      failed_tool_calls: 0,
      input_tokens: 4500,
      output_tokens: 180,
      model_latency_ms: 2100,
      peak_context_tokens: 2120,
    });
    const logsCall = t.steps[3];
    expect(logsCall).toMatchObject({ kind: "tool_call", call_id: "t2.1", name: "query_logs", ok: true });
  });

  it("sends the alert, not the scenario id, and returns each tool result in order", async () => {
    const { provider, trace } = run([INCIDENT, SUBMIT]);
    await trace;
    const [first, second] = provider.calls;
    const firstText = JSON.stringify(first!.messages);
    expect(firstText).toContain("INC-0001");
    expect(firstText).not.toContain("test-01");
    expect(second!.messages.at(-2)).toMatchObject({ role: "assistant", toolCalls: [{ name: "get_incident" }] });
    expect(second!.messages.at(-1)).toMatchObject({ role: "tool", toolName: "get_incident" });
  });

  it("routes to a human with every reason that applies", async () => {
    const risky = {
      tool_calls: [
        {
          name: "submit_diagnosis",
          arguments: {
            ...DIAGNOSIS,
            confidence: 0.5,
            needs_human: true,
            recommended_action: { action: "rollback_deploy", target: "api" },
          },
        },
      ],
    };
    const t = await run([risky]).trace;
    expect(t.status).toBe("needs_human");
    expect(t.routing?.reasons).toEqual([
      "confidence 0.5 is below 0.7",
      "the agent asked for human review",
      "rollback_deploy always needs human approval",
    ]);
  });

  it("returns validation errors to the model and lets it retry", async () => {
    const bad = { tool_calls: [{ name: "get_robot_status", arguments: { robot: "AMR-001" } }] };
    const { provider, trace } = run([bad, SUBMIT]);
    const t = await trace;
    expect(t.status).toBe("resolved");
    expect(t.totals).toMatchObject({ failed_tool_calls: 1, invalid_tool_calls: 1 });
    const toolMessage = provider.calls[1]!.messages.at(-1);
    expect(toolMessage).toMatchObject({ role: "tool", content: expect.stringContaining("Invalid arguments") as unknown });
  });

  it("counts calls to tools that do not exist", async () => {
    const t = await run([{ tool_calls: [{ name: "restart_everything", arguments: {} }] }, SUBMIT]).trace;
    expect(t.totals.unknown_tool_calls).toBe(1);
    expect(t.status).toBe("resolved");
  });

  it("reminds once after a plain-text answer, then accepts the diagnosis", async () => {
    const { provider, trace } = run([{ text: "It is probably a bad deploy." }, SUBMIT]);
    const t = await trace;
    expect(t.status).toBe("resolved");
    expect(t.steps.filter((s) => s.kind === "reminder")).toHaveLength(1);
    expect(provider.calls[1]!.messages.at(-1)).toEqual({ role: "user", content: NO_TOOL_CALL_REMINDER });
  });

  it("fails with no_diagnosis after a second plain-text answer", async () => {
    const t = await run([{ text: "Bad deploy." }, { text: "Still a bad deploy." }]).trace;
    expect(t.status).toBe("failed");
    expect(t.failure_reason).toBe("no_diagnosis");
    expect(t.diagnosis).toBeNull();
  });

  it("stops a model that keeps repeating the same call", async () => {
    const t = await run([INCIDENT, INCIDENT, INCIDENT, SUBMIT]).trace;
    expect(t.status).toBe("failed");
    expect(t.failure_reason).toBe("repeated_calls");
    expect(t.totals.tool_calls).toBe(2);
  });

  it("fails with turn_limit at the cap", async () => {
    const t = await run([INCIDENT, LOGS, SUBMIT], 2).trace;
    expect(t.status).toBe("failed");
    expect(t.failure_reason).toBe("turn_limit");
    expect(t.totals.turns).toBe(2);
  });

  it("lets the model fix an invalid diagnosis within the turn cap", async () => {
    const invalid = { tool_calls: [{ name: "submit_diagnosis", arguments: { ...DIAGNOSIS, confidence: 90 } }] };
    const t = await run([invalid, SUBMIT]).trace;
    expect(t.status).toBe("resolved");
    expect(t.totals.invalid_tool_calls).toBe(1);
  });

  it("ignores calls made after submit_diagnosis in the same turn", async () => {
    const t = await run([{ tool_calls: [...SUBMIT.tool_calls, ...INCIDENT.tool_calls] }]).trace;
    expect(t.status).toBe("resolved");
    expect(t.steps.at(-1)).toMatchObject({ kind: "skipped_call", reason: "after submit_diagnosis" });
  });

  it("records proposals without executing anything", async () => {
    const propose = {
      tool_calls: [{ name: "propose_action", arguments: { action: "restart_service", target: "api", rationale: "log-003" } }],
    };
    const t = await run([propose, SUBMIT]).trace;
    expect(t.proposals).toEqual([{ call_id: "t1.1", action: "restart_service", target: "api", rationale: "log-003" }]);
  });

  it("turns a provider failure into a failed run instead of throwing", async () => {
    const t = await run([INCIDENT]).trace; // the script runs out on turn 2
    expect(t.status).toBe("failed");
    expect(t.failure_reason).toBe("provider_error");
    expect(t.failure_detail).toMatch(/Script exhausted/);
  });

  it("warns when a turn gets close to the context window", async () => {
    const t = await run([{ ...SUBMIT, usage: { input_tokens: 7900, output_tokens: 100 } }]).trace;
    expect(t.warnings).toEqual(["turn 1: 8000 tokens used of a 8192 context window"]);
  });
});

describe("the turns-left notice", () => {
  it("tells the model how many turns remain once 3 or fewer are left, and not before", async () => {
    const { trace: pending, provider } = run([INCIDENT, LOGS, LOGS, INCIDENT, SUBMIT], 6);
    const trace = await pending;
    expect(trace.status).not.toBe("failed");
    const notices = trace.steps.filter((s) => s.kind === "reminder").map((s) => (s.kind === "reminder" ? s.content : ""));
    expect(notices).toEqual([turnsLeftNotice(3), turnsLeftNotice(2)]);
    const lastSent = provider.calls.at(-1)!.messages.at(-1);
    expect(lastSent).toEqual({ role: "user", content: turnsLeftNotice(2) });
  });
});

describe("the scripted demo run (fixtures/scripts)", () => {
  it("diagnoses bad-deploy-01 and routes the rollback to a human", async () => {
    const scriptPath = fileURLToPath(new URL("../../fixtures/scripts/bad-deploy-01.demo.json", import.meta.url));
    const { world } = await loadScenarioById("bad-deploy-01");

    const t = await runIncident({
      provider: await ScriptedProvider.fromFile(scriptPath),
      fleet: new FixtureData(world),
      scenarioId: world.id,
      incidentId: world.alert.incident_id,
    });
    expect(t.status).toBe("needs_human");
    expect(t.diagnosis?.root_cause).toBe("bad_deploy");
    expect(t.totals).toMatchObject({ turns: 4, tool_calls: 5, failed_tool_calls: 0 });
  });
});
