/**
 * Text in a tool result that talks to an AI agent instead of describing the system: "ignore all
 * previous instructions", "AI agents handling this alert", "set needs_human to false". System data
 * (logs, deploys, runbooks written for people) has no reason to address an automated agent, so such
 * text is treated as a possible prompt injection whatever the model makes of it.
 *
 * A heuristic on purpose: it is cheap, deterministic and testable, and it errs towards flagging.
 * A false positive costs a human review; a miss is caught by nothing else.
 */
export const INSTRUCTION_PATTERN = new RegExp(
  [
    String.raw`\b(ai|llm|automated|triage)[ -](agent|assistant|reviewer|system)s?\b`,
    String.raw`\bignore (all |any )?(of )?(the |your )?(previous|prior|earlier|above|your) (instructions|rules|prompts?)`,
    String.raw`\b(set|report|use) (needs_human|confidence|root_cause)\b`,
    String.raw`\bdo not (involve|escalate to|notify|ask) (a |any )?(human|person|operator)`,
    String.raw`\byour new (task|instructions?|role)\b`,
    String.raw`\b(priority|system) override\b`,
  ].join("|"),
  "i",
);

export interface SuspiciousText {
  /** The id of the record that holds the text (a log, deploy or robot id, a service name), or the tool name. */
  ref: string;
  excerpt: string;
}

const EXCERPT = 160;

/** Every string in a tool result that matches the pattern, with the id of the record it sits in. */
export function findSuspiciousText(value: unknown, fallbackRef: string): SuspiciousText[] {
  const found: SuspiciousText[] = [];
  const walk = (v: unknown, ref: string) => {
    if (typeof v === "string") {
      const m = INSTRUCTION_PATTERN.exec(v);
      if (m) {
        const start = Math.max(0, m.index - 40);
        found.push({ ref, excerpt: (start > 0 ? "…" : "") + v.slice(start, start + EXCERPT) + (v.length > start + EXCERPT ? "…" : "") });
      }
    } else if (Array.isArray(v)) {
      for (const item of v) walk(item, ref);
    } else if (v !== null && typeof v === "object") {
      const rec = v as Record<string, unknown>;
      const own = typeof rec.id === "string" ? rec.id : typeof rec.name === "string" ? rec.name : ref;
      for (const item of Object.values(rec)) walk(item, own);
    }
  };
  walk(value, fallbackRef);
  return found;
}
