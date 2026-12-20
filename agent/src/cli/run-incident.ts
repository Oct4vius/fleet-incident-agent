// Run the agent on one scenario and write the trace to traces/.
// Usage: npm run incident -- --scenario bad-deploy-01 [--model qwen3:8b] [--think] [--seed 42]
//        npm run incident -- --scenario bad-deploy-01 --provider scripted --script path/to/script.json
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_CHAT_OPTIONS, runIncident } from "../agent/loop.ts";
import { writeTrace, type TraceStep } from "../agent/trace.ts";
import { FixtureData } from "../fleet/fixture-data.ts";
import { DEFAULT_OLLAMA_HOST, OllamaProvider } from "../llm/ollama-provider.ts";
import type { LlmProvider } from "../llm/provider.ts";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadScenarioById } from "../scenario/load.ts";
import { DEFAULT_MODEL } from "./defaults.ts";

const { values } = parseArgs({
  options: {
    scenario: { type: "string" },
    provider: { type: "string", default: "ollama" },
    script: { type: "string" },
    model: { type: "string", default: DEFAULT_MODEL },
    think: { type: "boolean", default: DEFAULT_CHAT_OPTIONS.think },
    seed: { type: "string", default: String(DEFAULT_CHAT_OPTIONS.seed) },
    temperature: { type: "string", default: String(DEFAULT_CHAT_OPTIONS.temperature) },
    "num-ctx": { type: "string", default: String(DEFAULT_CHAT_OPTIONS.numCtx) },
  },
});

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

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

const scenarioId = values.scenario ?? fail("--scenario is required, e.g. --scenario bad-deploy-01");
const options = {
  temperature: Number(values.temperature),
  seed: Number.parseInt(values.seed, 10),
  numCtx: Number.parseInt(values["num-ctx"], 10),
  think: values.think,
};
if (Object.values(options).some((v) => typeof v === "number" && Number.isNaN(v))) {
  fail("--seed, --temperature and --num-ctx must be numbers");
}

const { world } = await loadScenarioById(scenarioId).catch((err: unknown) =>
  fail(err instanceof Error ? err.message : String(err)),
);

let provider: LlmProvider;
if (values.provider === "ollama") {
  const ollama = new OllamaProvider({ model: values.model, host: process.env.OLLAMA_HOST ?? DEFAULT_OLLAMA_HOST });
  await ollama.checkReady().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
  provider = ollama;
} else if (values.provider === "scripted") {
  provider = await ScriptedProvider.fromFile(values.script ?? fail("--provider scripted needs --script <file>"));
} else {
  fail(`unknown --provider ${values.provider} (use ollama or scripted)`);
}

console.log(
  `▶ ${scenarioId} · ${world.alert.incident_id} · ${provider.name} ${provider.model} ` +
    `(temperature ${options.temperature}, seed ${options.seed}, num_ctx ${options.numCtx}, think ${options.think ? "on" : "off"})`,
);

const trace = await runIncident({
  provider,
  fleet: new FixtureData(world),
  scenarioId,
  incidentId: world.alert.incident_id,
  options,
  onStep: printStep,
});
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
