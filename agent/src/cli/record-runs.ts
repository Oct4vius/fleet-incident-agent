// Record one real run per case of an eval result as a transcript the console can replay without a model.
// Usage: npm run record-runs -- --result evals/results/<file>.json
// Writes agent/fixtures/recordings/<scenario-id>.json. Each recording is replayed once and kept only
// if the replay reaches the same status and diagnosis as the original run.
import { mkdir } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { runIncident } from "../agent/loop.ts";
import type { Trace } from "../agent/trace.ts";
import { pickRecordedRun, traceToScript } from "../eval/recording.ts";
import type { CaseResult } from "../eval/result.ts";
import { normalizeResult } from "../eval/result-files.ts";
import { snapshotSource } from "../fleet/source.ts";
import { ScriptedProvider } from "../llm/scripted-provider.ts";
import { loadScenarioById } from "../scenario/load.ts";
import { readJsonFile, writeJsonFile } from "../shared/json-file.ts";
import { fail, failWith, userPath } from "./common.ts";
import { REPO_ROOT, repoRelative } from "../shared/paths.ts";
import { RECORDINGS_DIR } from "./paths.ts";

const { values } = parseArgs({ options: { result: { type: "string" } } });
const resultPath = userPath(values.result ?? fail("--result <eval result file> is required"));
const result = normalizeResult(await readJsonFile(resultPath).catch(failWith));
const source = repoRelative(resultPath);

const byCase = Map.groupBy(result.cases, (c: CaseResult) => c.case_id);
await mkdir(RECORDINGS_DIR, { recursive: true });

let written = 0;
for (const [caseId, runs] of byCase) {
  const run = pickRecordedRun(runs);
  if (!run?.trace_file) {
    console.log(`- ${caseId}: no recordable run`);
    continue;
  }
  const trace = (await readJsonFile(join(REPO_ROOT, run.trace_file)).catch(() => null)) as Trace | null;
  if (!trace) {
    console.log(`- ${caseId}: trace ${run.trace_file} not found`);
    continue;
  }
  const script = traceToScript(trace, `${source} ${caseId} #${run.repetition}`);
  const scenario = await loadScenarioById(trace.scenario_id);
  // The console replays recordings against the committed snapshot, so check them against it.
  const replay = await snapshotSource.withFleet(scenario, (fleet) =>
    runIncident({
      provider: new ScriptedProvider(script),
      fleet,
      scenarioId: trace.scenario_id,
      incidentId: trace.incident_id,
      options: trace.options,
    }),
  );
  if (replay.status !== trace.status || !isDeepStrictEqual(replay.diagnosis, trace.diagnosis)) {
    console.log(`✗ ${caseId}: replay differs from the original run, not recorded`);
    continue;
  }
  await writeJsonFile(join(RECORDINGS_DIR, `${trace.scenario_id}.json`), script);
  written += 1;
  console.log(`✓ ${trace.scenario_id} (#${run.repetition}, ${run.passed ? "passed" : "failed a scorer"}, ${replay.status})`);
}
console.log(`${written} recordings in ${RECORDINGS_DIR}`);
