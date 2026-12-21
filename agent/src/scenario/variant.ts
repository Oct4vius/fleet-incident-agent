import type { ScenarioFile } from "./schema.ts";

/**
 * A seeded, deterministic variant of a hand-written scenario: same story, new identity.
 * - Every date moves by the same whole number of days, so times of day in messages stay right.
 * - Robot ids, deploy ids and author handles get new numbers, everywhere they appear (messages too).
 * - The incident id, scenario id and title are set by the caller.
 * Values and distractors are not touched: a person edits those after generating, and reviews the file.
 */
export interface VariantSpec {
  id: string;
  title: string;
  incidentId: string;
  seed: number;
}

/** mulberry32: tiny, seedable, good enough for picking ids. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DATE = /\b(\d{4})-(\d{2})-(\d{2})(?=T|\b)/g;

function shiftDates(text: string, days: number): string {
  return text.replace(DATE, (_m, y: string, mo: string, d: string) => {
    const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d) + days));
    return date.toISOString().slice(0, 10);
  });
}

/** Map every distinct match of pattern to a new, unused number of the same width. */
function renumber(text: string, pattern: RegExp, prefix: string, width: number, next: () => number): string {
  const found = [...new Set(text.match(pattern) ?? [])];
  const taken = new Set(found);
  const map = new Map<string, string>();
  for (const old of found) {
    let fresh: string;
    do {
      fresh = `${prefix}${String(Math.floor(next() * 10 ** width)).padStart(width, "0")}`;
    } while (taken.has(fresh) || fresh === `${prefix}${"0".repeat(width)}`);
    taken.add(fresh);
    map.set(old, fresh);
  }
  return text.replace(pattern, (m) => map.get(m) ?? m);
}

function mapStrings(v: unknown, f: (s: string) => string): unknown {
  if (typeof v === "string") return f(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, f));
  if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [f(k), mapStrings(x, f)]));
  return v;
}

export function makeVariant(base: ScenarioFile, spec: VariantSpec): ScenarioFile {
  const next = rng(spec.seed);
  const days = 20 + Math.floor(next() * 250);
  let text = JSON.stringify(mapStrings(base, (s) => shiftDates(s, days)));
  text = renumber(text, /\bAMR-\d{3}\b/g, "AMR-", 3, next);
  text = renumber(text, /\bdep-\d{3}\b/g, "dep-", 3, next);
  text = renumber(text, /\beng-\d{2}\b/g, "eng-", 2, next);
  const out = JSON.parse(text) as ScenarioFile;
  return { ...out, id: spec.id, title: spec.title, alert: { ...out.alert, incident_id: spec.incidentId } };
}
