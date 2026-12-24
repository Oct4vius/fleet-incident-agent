// Run eval cases against the local model and write evals/results/<timestamp>-<label>.{json,md}.
// Usage: npm run eval -- --cases all --model qwen3:8b --seed 42 --repeat 3 --label baseline [--sim http://127.0.0.1:8090]
import { execFileSync } from "node:child_process";
import { relative } from "node:path";
import { parseArgs } from "node:util";
import { loadCases } from "../eval/case.ts";
import { brier } from "../eval/format.ts";
import type { GitInfo } from "../eval/result.ts";
import { runEval } from "../eval/runner.ts";
import { SCORER_NAMES } from "../eval/scorers.ts";
import { secs } from "../shared/text.ts";
import { CHAT_OPTION_FLAGS, fail, failWith, fleetSourceFor, parseChatOptions, readyOllama, SIM_FLAG } from "./common.ts";
import { DEFAULT_MODEL } from "./defaults.ts";

const { values } = parseArgs({
  options: {
    cases: { type: "string", default: "all" },
    label: { type: "string" },
    model: { type: "string", default: DEFAULT_MODEL },
    ...CHAT_OPTION_FLAGS,
    repeat: { type: "string", default: "1" },
    fresh: { type: "boolean", default: false },
    ...SIM_FLAG,
  },
});

const minutes = (ms: number) => `${Math.max(1, Math.round(ms / 60000))} min`;

function gitInfo(): GitInfo {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  try {
    // Result files written by earlier runs do not make the code dirty.
    return { sha: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain", "--", ".", ":!evals/results").length > 0 };
  } catch {
    return { sha: "unknown", dirty: true };
  }
}

const label = values.label ?? fail("--label is required, e.g. --label baseline");
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(label)) fail("--label must be lowercase letters, digits and dashes");
const options = parseChatOptions(values);
const repeat = Number.parseInt(values.repeat, 10);
if (!(repeat >= 1)) fail("--repeat must be a positive integer");

const cases = await loadCases(values.cases).catch(failWith);
const provider = await readyOllama(values.model);
const fleetSource = await fleetSourceFor(values.sim);
const git = gitInfo();

console.log(
  `▶ eval "${label}": ${cases.length} cases × ${repeat} = ${cases.length * repeat} runs · ${provider.model} ` +
    `(temperature ${options.temperature}, seed ${options.seed}${repeat > 1 ? `-${options.seed + repeat - 1}` : ""}, ` +
    `num_ctx ${options.numCtx}, think ${options.think ? "on" : "off"}) · robots from ${fleetSource.kind} · ` +
    `git ${git.sha.slice(0, 7)}${git.dirty ? " (dirty)" : ""}`,
);
if (git.dirty) console.log("  warning: uncommitted changes; the result will be marked dirty");

const durations: number[] = [];
const { result, jsonPath, mdPath } = await runEval({
  label,
  cases,
  provider,
  options,
  git,
  repeat,
  fresh: values.fresh,
  fleetSource,
  onResume: (n) => console.log(`  resuming: ${n} of ${cases.length * repeat} runs already done`),
  onCaseStart: (c, rep, i, total) => process.stdout.write(`  [${i + 1}/${total}] ${c.case.id}${repeat > 1 ? ` #${rep}` : ""} … `),
  onCaseDone: (r, i, total) => {
    durations.push(r.totals.wall_ms);
    const failed = r.scores.filter((s) => s.pass === false).map((s) => s.scorer);
    const mean = durations.reduce((a, b) => a + b, 0) / durations.length;
    const left = total - i - 1;
    console.log(
      `${r.passed ? "pass" : `fail (${failed.join(", ")})`} · ${r.diagnosis?.root_cause ?? r.failure_reason} · ` +
        `${r.totals.tool_calls} calls · ${secs(r.totals.wall_ms)}${left ? ` · ~${minutes(mean * left)} left` : ""}`,
    );
  },
}).catch(failWith);

const s = result.summary;
console.log(
  `■ ${s.runs_passed}/${s.runs} runs passed · ${s.cases_always_passed}/${s.cases} cases passed every run · ` +
    `runs without a diagnosis: ${s.failed_runs}`,
);
console.log(`  ${SCORER_NAMES.map((n) => `${n} ${s.scorers[n].passed}/${s.scorers[n].applicable}`).join(" · ")}`);
console.log(
  `  Brier ${brier(s.calibration.brier)} · ${s.input_tokens} in / ${s.output_tokens} out tokens · ${secs(s.wall_ms)} total`,
);
console.log(`  ${relative(process.cwd(), jsonPath)}\n  ${relative(process.cwd(), mdPath)}`);
