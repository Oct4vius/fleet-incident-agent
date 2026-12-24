// Progress of an unfinished eval run, saved after every case so the same command can resume it.
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { readJsonFileIfExists, writeJsonFile } from "../shared/json-file.ts";
import type { CaseResult, RunHeader } from "./result.ts";

export interface PartialRun {
  header: RunHeader;
  cases: CaseResult[];
}

export class ResumeMismatchError extends Error {}

/** Fields that must match to resume; started_at may differ. */
const RESUME_KEYS = ["git", "provider", "model", "options", "prompt_version", "limits", "routing_policy", "case_ids", "repeat", "fleet"] as const;

function differences(a: RunHeader, b: RunHeader): string[] {
  return RESUME_KEYS.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** <results dir>/<label>.partial.json */
export class PartialRunFile {
  readonly path: string;

  constructor(dir: string, label: string) {
    this.path = join(dir, `${label}.partial.json`);
  }

  /**
   * The saved progress of the same run, or null if there is none.
   * Throws ResumeMismatchError when a run with this label was started with other settings.
   */
  async resume(header: RunHeader): Promise<PartialRun | null> {
    const previous = (await readJsonFileIfExists(this.path)) as PartialRun | null;
    if (!previous) return null;
    const diff = differences(previous.header, header);
    if (diff.length > 0) {
      throw new ResumeMismatchError(
        `A partial run labelled "${header.label}" exists with a different ${diff.join(", ")}. ` +
          "Use another --label, or --fresh to discard it.",
      );
    }
    return previous;
  }

  save(run: PartialRun): Promise<void> {
    return writeJsonFile(this.path, run);
  }

  remove(): Promise<void> {
    return rm(this.path, { force: true });
  }
}
