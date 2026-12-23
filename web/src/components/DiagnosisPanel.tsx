import { confidence, humanize } from "../lib/format.ts";
import { evidenceCallId } from "../lib/evidence.ts";
import type { Trace } from "../lib/types.ts";

/** The agent's conclusion, with each evidence item linked to the tool call that showed it. */
export function DiagnosisPanel({ trace, onJump }: { trace: Trace; onJump: (callId: string) => void }) {
  const d = trace.diagnosis;
  if (!d) {
    return (
      <section className="panel">
        <h2>No diagnosis</h2>
        <p className="text-critical">
          {trace.failure_reason ? humanize(trace.failure_reason) : "failed"}: {trace.failure_detail}
        </p>
      </section>
    );
  }
  return (
    <section className="panel">
      <h2>Diagnosis</h2>
      <dl className="facts">
        <dt>Root cause</dt>
        <dd className="strong">{humanize(d.root_cause)}</dd>
        <dt>Confidence</dt>
        <dd>{confidence(d.confidence)}</dd>
        <dt>Recommended</dt>
        <dd>
          {humanize(d.recommended_action.action)} <span className="mono">{d.recommended_action.target}</span>
        </dd>
      </dl>
      <p>{d.summary}</p>
      <h3>Evidence</h3>
      <ul className="evidence">
        {d.evidence.map((ev, i) => {
          const callId = evidenceCallId(trace.steps, ev);
          return (
            <li key={`${ev.ref}-${i}`}>
              {callId ? (
                <button type="button" className="link mono" onClick={() => onJump(callId)}>
                  {ev.ref} ↗
                </button>
              ) : (
                <span className="mono text-critical" title="No result of this tool contains this ref">
                  {ev.ref} (not found)
                </span>
              )}{" "}
              <span className="muted">{ev.tool}</span> · {ev.claim}
            </li>
          );
        })}
      </ul>
      {d.open_questions.length > 0 ? (
        <>
          <h3>Open questions</h3>
          <ul>
            {d.open_questions.map((qn) => (
              <li key={qn}>{qn}</li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
