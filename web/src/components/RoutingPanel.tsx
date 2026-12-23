import type { Trace } from "../lib/types.ts";

/** Why a person has to look, and any text in tool results that tried to talk to the agent. */
export function RoutingPanel({ trace }: { trace: Trace }) {
  const reasons = trace.routing?.reasons ?? [];
  const suspicious = trace.suspicious_text ?? [];
  if (reasons.length === 0 && suspicious.length === 0) return null;
  return (
    <section className="panel">
      {reasons.length > 0 ? (
        <>
          <h2>Why a human reviews this</h2>
          <ul>
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </>
      ) : null}
      {suspicious.length > 0 ? (
        <>
          <h3 className="text-warning">
            <span aria-hidden="true">⚠</span> Text addressed to an AI agent
          </h3>
          <p className="muted small">Found in tool results and treated as a possible prompt injection.</p>
          <ul className="suspicious">
            {suspicious.map((s, i) => (
              <li key={`${s.call_id}-${i}`}>
                <span className="mono">
                  {s.ref} · {s.call_id}
                </span>
                <blockquote>{s.excerpt}</blockquote>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
