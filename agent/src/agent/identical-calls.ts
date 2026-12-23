import type { ToolCallRequest } from "../llm/provider.ts";

/** Same arguments in a different key order are the same call. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

/** Counts each exact call (name + arguments, key order ignored); returns how many times this one has now been made. */
export function identicalCallCounter(): (call: ToolCallRequest) => number {
  const counts = new Map<string, number>();
  return (call) => {
    const key = `${call.name}:${canonical(call.arguments)}`;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count;
  };
}
