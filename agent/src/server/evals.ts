import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { compareResults } from "../eval/compare.ts";
import { type EvalResult, normalizeResult } from "../eval/runner.ts";
import type { CompareResponse, EvalDetail, EvalFileSummary } from "./api-types.ts";
import { NotFoundError } from "./incidents.ts";

/** Finished result files only: <timestamp>-<label>.json. Partial runs and compare reports are left out. */
const RESULT_FILE = /^\d{4}-\d{2}-\d{2}T[\w-]+\.json$/;

export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i] ?? null;
}

function summarize(file: string, r: EvalResult): EvalFileSummary {
  return {
    file,
    label: r.label,
    started_at: r.started_at,
    finished_at: r.finished_at,
    model: r.model,
    prompt_version: r.prompt_version,
    git_sha: r.git.sha.slice(0, 7),
    repeat: r.repeat,
    summary: r.summary,
  };
}

/** Reads committed eval results from evals/results/. Read-only: the console never runs an eval. */
export class EvalStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  async #read(file: string): Promise<EvalResult> {
    if (!RESULT_FILE.test(file)) throw new NotFoundError(`No eval result ${file}`);
    const text = await readFile(join(this.#dir, file), "utf8").catch(() => {
      throw new NotFoundError(`No eval result ${file}`);
    });
    return normalizeResult(JSON.parse(text));
  }

  async list(): Promise<EvalFileSummary[]> {
    const files = (await readdir(this.#dir).catch(() => [] as string[])).filter((f) => RESULT_FILE.test(f)).sort().reverse();
    return Promise.all(files.map(async (f) => summarize(f, await this.#read(f))));
  }

  async get(file: string): Promise<EvalDetail> {
    const result = await this.#read(file);
    const latencies = result.cases.map((c) => c.totals.wall_ms).sort((a, b) => a - b);
    const n = result.cases.length;
    return {
      file,
      result,
      latency_ms: { p50: percentile(latencies, 50), p95: percentile(latencies, 95) },
      tokens_per_run: n ? { input: Math.round(result.summary.input_tokens / n), output: Math.round(result.summary.output_tokens / n) } : null,
    };
  }

  async compare(a: string, b: string): Promise<CompareResponse> {
    const [ra, rb] = await Promise.all([this.#read(a), this.#read(b)]);
    const c = compareResults(ra, rb);
    return { ...c, a: summarize(a, ra), b: summarize(b, rb) };
  }
}
