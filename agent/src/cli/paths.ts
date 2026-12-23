import { fileURLToPath } from "node:url";

/** Recorded transcripts of real runs, one per scenario: <scenario-id>.json. */
export const RECORDINGS_DIR = fileURLToPath(new URL("../../fixtures/recordings/", import.meta.url));
