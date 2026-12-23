import { relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root, for paths that are stored relative to it (trace files, eval sources). */
export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** A path relative to the repo root, with forward slashes on every OS. */
export const repoRelative = (path: string): string => relative(REPO_ROOT, path).replaceAll("\\", "/");
