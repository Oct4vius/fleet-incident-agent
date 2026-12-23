/** The message of anything thrown, for logs and CLI output. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Milliseconds as seconds with one decimal, e.g. "12.3s". */
export function secs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
