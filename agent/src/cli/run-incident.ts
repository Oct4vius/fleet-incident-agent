// Run the agent on one scenario and write the trace to traces/.
// Usage: npm run incident -- --scenario bad-deploy-01 [--model qwen3:8b] [--think] [--seed 42]
//        npm run incident -- --scenario bad-deploy-01 --provider scripted --script path/to/script.json
//        add --sim http://127.0.0.1:8090 to read robots from the running fleet simulator
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { runIncident } from "../agent/loop.ts";
import { writeTrace, type TraceStep } from "../agent/trace.ts";
import type { LlmProvider } from "../llm/provider.ts";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadScenarioById } from "../scenario/load.ts";
import { secs } from "../shared/text.ts";
import { CHAT_OPTION_FLAGS, fail, failWith, fleetSourceFor, parseChatOptions, readyOllama, SIM_FLAG } from "./common.ts";
import { DEFAULT_MODEL } from "./defaults.ts";

const { values } = parseArgs({
  options: {
    scenario: { type: "string" },
    provider: { type: "string", default: "ollama" },
    script: { type: "string" },
    model: { type: "string", default: DEFAULT_MODEL },
    ...CHAT_OPTION_FLAGS,
    ...SIM_FLAG,
  },
});

function printStep(step: TraceStep) {
  switch (step.kind) {
    case "model_turn": {
      const calls = step.tool_calls.map((c) => c.name).join(", ") || "(text only)";
      console.log(
        `  turn ${step.turn}  ${secs(step.latency_ms)}  in ${step.input_tokens} / out ${step.output_tokens} tokens  → ${calls}`,
      );
      if (step.text.trim()) console.log(`    text: ${step.text.trim().slice(0, 200)}`);
      break;
    }
    case "tool_call":
      console.log(`    ${step.ok ? "✓" : "✗"} ${step.call_id} ${step.name}${step.ok ? "" : ` (${step.failure})`}`);
      for (const n of step.normalized) console.log(`      ~ ${n}`);
      if (!step.ok) console.log(`      ${String(step.result).split("\n").join("\n      ")}`);
      break;
    case "skipped_call":
      console.log(`    - ${step.call_id} ${step.name} skipped: ${step.reason}`);
      break;
    case "reminder":
      console.log("    ↺ reminder sent: finish with submit_diagnosis");
      break;
  }
}

async function providerFromFlags(): Promise<LlmProvider> {
  if (values.provider === "ollama") return readyOllama(values.model);
  if (values.provider === "scripted") {
    return ScriptedProvider.fromFile(values.script ?? fail("--provider scripted needs --script <file>"));
  }
  return fail(`unknown --provider ${values.provider} (use ollama or scripted)`);
}

const scenarioId = values.scenario ?? fail("--scenario is required, e.g. --scenario bad-deploy-01");
const options = parseChatOptions(values);
const scenario = await loadScenarioById(scenarioId).catch(failWith);
const { world } = scenario;
const provider = await providerFromFlags();
const fleetSource = await fleetSourceFor(values.sim);

console.log(
  `▶ ${scenarioId} · ${world.alert.incident_id} · ${provider.name} ${provider.model} ` +
    `(temperature ${options.temperature}, seed ${options.seed}, num_ctx ${options.numCtx}, think ${options.think ? "on" : "off"}) · ` +
    `robots from ${fleetSource.kind}`,
);

const trace = await fleetSource.withFleet(scenario, (fleet) =>
  runIncident({ provider, fleet, scenarioId, incidentId: world.alert.incident_id, options, onStep: printStep }),
);
const path = await writeTrace(trace);

console.log(`■ status: ${trace.status}${trace.failure_reason ? ` (${trace.failure_reason}: ${trace.failure_detail})` : ""}`);
if (trace.diagnosis) {
  const d = trace.diagnosis;
  console.log(`  root cause: ${d.root_cause}  confidence ${d.confidence}`);
  console.log(`  action: ${d.recommended_action.action} → ${d.recommended_action.target}`);
  console.log(`  summary: ${d.summary}`);
  console.log(`  evidence: ${d.evidence.map((e) => `${e.tool}:${e.ref}`).join(", ")}`);
}
if (trace.routing?.needsHuman) console.log(`  needs human: ${trace.routing.reasons.join("; ")}`);
const t = trace.totals;
console.log(
  `  totals: ${t.turns} turns, ${t.tool_calls} tool calls (${t.failed_tool_calls} failed), ` +
    `${t.normalized_tool_calls} normalized, ${t.input_tokens} in / ${t.output_tokens} out tokens, peak context ${t.peak_context_tokens}, ` +
    `model time ${secs(t.model_latency_ms)}, wall ${secs(t.wall_ms)}`,
);
for (const w of trace.warnings) console.log(`  warning: ${w}`);
console.log(`  trace: ${relative(process.cwd(), path)}`);
