/**
 * The layout every scenario file uses: a value goes on one line if it fits in WIDTH columns,
 * and metric points go two per line. Keeps hand-written and generated files diffable.
 */
const WIDTH = 230;

function inline(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(inline).join(", ")}]`;
  if (v !== null && typeof v === "object") {
    const entries = Object.entries(v);
    return entries.length === 0 ? "{}" : `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(", ")} }`;
  }
  return JSON.stringify(v);
}

const isPoint = (x: unknown) =>
  x !== null && typeof x === "object" && !Array.isArray(x) && Object.keys(x).join() === "ts,value";

export function formatScenarioJson(v: unknown, indent = 0): string {
  const pad = "  ".repeat(indent);
  const pad2 = "  ".repeat(indent + 1);
  const one = inline(v);
  const empty = Array.isArray(v) ? v.length === 0 : v !== null && typeof v === "object" && Object.keys(v).length === 0;
  if (pad.length + one.length <= WIDTH || v === null || typeof v !== "object" || empty) return one;
  if (Array.isArray(v)) {
    if (v.every(isPoint)) {
      const rows: string[] = [];
      for (let i = 0; i < v.length; i += 2) rows.push(v.slice(i, i + 2).map(inline).join(", "));
      return `[\n${rows.map((r) => pad2 + r).join(",\n")}\n${pad}]`;
    }
    return `[\n${v.map((x) => pad2 + formatScenarioJson(x, indent + 1)).join(",\n")}\n${pad}]`;
  }
  const body = Object.entries(v).map(([k, x]) => `${pad2}${JSON.stringify(k)}: ${formatScenarioJson(x, indent + 1)}`);
  return `{\n${body.join(",\n")}\n${pad}}`;
}
