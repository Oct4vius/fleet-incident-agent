import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { compareResults } from "../eval/compare.ts";
import type { EvalResult } from "../eval/result.ts";
import { normalizeResult, RESULT_FILE_NAME } from "../eval/result-files.ts";
import { readJsonFileIfExists } from "../shared/json-file.ts";
import type { CompareResponse, EvalDetail, EvalFileSummary } from "./api-types.ts";
import { NotFoundError } from "./errors.ts";

export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i] ?? null;
}

function fileSummary(file: string, r: EvalResult): EvalFileSummary {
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
    const raw = RESULT_FILE_NAME.test(file) ? await readJsonFileIfExists(join(this.#dir, file)) : null;
    if (raw === null) throw new NotFoundError(`No eval result ${file}`);
    return normalizeResult(raw);
  }

  async list(): Promise<EvalFileSummary[]> {
    const files = (await readdir(this.#dir).catch(() => [] as string[])).filter((f) => RESULT_FILE_NAME.test(f)).sort().reverse();
    return Promise.all(files.map(async (f) => fileSummary(f, await this.#read(f))));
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
    return { ...c, a: fileSummary(a, ra), b: fileSummary(b, rb) };
  }
}
