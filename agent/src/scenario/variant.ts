import { ID_FORMATS, idPattern, type IdFormat, type ScenarioFile } from "./schema.ts";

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

/** Map every distinct id of this format in the text to a new, unused number of the same width. */
function renumber(text: string, format: IdFormat, next: () => number): string {
  const { prefix, digits: width } = format;
  const pattern = idPattern(format, "inText");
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

/** Ids that get new numbers, in this order (the order decides which random numbers each one draws). */
const RENUMBERED: readonly IdFormat[] = [ID_FORMATS.robot, ID_FORMATS.deploy, ID_FORMATS.author];

/** Works on a scenario file (with its fleet block) and on an assembled scenario alike. */
export function makeVariant<T extends Pick<ScenarioFile, "id" | "title" | "alert">>(base: T, spec: VariantSpec): T {
  const next = rng(spec.seed);
  const days = 20 + Math.floor(next() * 250);
  let text = JSON.stringify(mapStrings(base, (s) => shiftDates(s, days)));
  for (const format of RENUMBERED) text = renumber(text, format, next);
  const out = JSON.parse(text) as T;
  return { ...out, id: spec.id, title: spec.title, alert: { ...out.alert, incident_id: spec.incidentId } };
}
