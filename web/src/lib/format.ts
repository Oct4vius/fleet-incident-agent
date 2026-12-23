// Display formatting, shared by every page.

export const pct = (rate: number | null | undefined): string => (rate == null ? "n/a" : `${Math.round(rate * 100)}%`);

export const signedPoints = (a: number | null, b: number | null): string | null => {
  if (a == null || b == null) return null;
  const d = Math.round((b - a) * 100);
  return `${d > 0 ? "+" : ""}${d} pp`;
};

export const secs = (ms: number | null | undefined): string => (ms == null ? "n/a" : `${(ms / 1000).toFixed(1)}s`);

export const count = (n: number): string => n.toLocaleString("en-US");

export const confidence = (c: number | null): string => (c == null ? "–" : c.toFixed(2));

const DATE_TIME = { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" } as const;

/** When something happened on this machine (runs, decisions): local time. */
export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", DATE_TIME);
}

/** A time inside a scenario: UTC, the same clock its logs, deploys and metrics use. */
export function scenarioTime(iso: string): string {
  return `${new Date(iso).toLocaleString("en-GB", { ...DATE_TIME, timeZone: "UTC" })} UTC`;
}

/** Compact JSON for one-line display of tool arguments. */
export function compactJson(value: unknown): string {
  return JSON.stringify(value) ?? "";
}

/** Readable JSON for tool results, cut so one step cannot fill the screen. */
export function previewJson(value: unknown, maxChars = 1200): { text: string; cut: boolean } {
  const text = typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "");
  return text.length > maxChars ? { text: `${text.slice(0, maxChars)}\n…`, cut: true } : { text, cut: false };
}

export const humanize = (snake: string): string => snake.replaceAll("_", " ");
