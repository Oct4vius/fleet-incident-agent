import { useState } from "react";
import { api } from "../lib/api.ts";
import { dateTime } from "../lib/format.ts";
import type { Decision, IncidentDetail } from "../lib/types.ts";
import { Notice } from "./Notice.tsx";

/**
 * Approve or reject a routed incident once. Approving runs the action in the fleet simulator when
 * it can (pausing a robot); otherwise the decision is only recorded.
 */
export function DecisionPanel({ detail, onDecided }: { detail: IncidentDetail; onDecided: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<Decision["decision"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (detail.decision) {
    const d = detail.decision;
    return (
      <section className="panel">
        <h2>Decision</h2>
        <p>
          <span className={d.decision === "approved" ? "text-good" : "text-critical"}>
            <span aria-hidden="true">{d.decision === "approved" ? "✓" : "✕"}</span> {d.decision === "approved" ? "Approved" : "Rejected"}
          </span>{" "}
          <span className="muted">{dateTime(d.decided_at)}</span>
        </p>
        {d.note ? <blockquote>{d.note}</blockquote> : null}
        {d.execution ? (
          <p className={d.executed ? "small" : "muted small"}>
            {d.executed ? <span aria-hidden="true">▶ </span> : null}
            {d.execution}
          </p>
        ) : null}
      </section>
    );
  }
  if (detail.summary.status !== "needs_human") return null;

  const decide = async (decision: Decision["decision"]) => {
    setBusy(decision);
    setError(null);
    try {
      await api.decide(detail.summary.run_id, decision, note.trim() || null);
      onDecided();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="panel panel-accent">
      <h2>Your decision</h2>
      <label className="field">
        <span>Note (optional)</span>
        <textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="actions">
        <button type="button" className="button button-primary" disabled={busy !== null} onClick={() => void decide("approved")}>
          {busy === "approved" ? "Approving…" : "Approve"}
        </button>
        <button type="button" className="button" disabled={busy !== null} onClick={() => void decide("rejected")}>
          {busy === "rejected" ? "Rejecting…" : "Reject"}
        </button>
      </div>
      <p className="muted small">
        Your decision is recorded with the trace. Approving runs the action in the fleet simulator if it can; nothing outside the
        simulator is ever touched.
      </p>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </section>
  );
}
