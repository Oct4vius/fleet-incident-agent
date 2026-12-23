import { useCallback, useEffect, useState } from "react";
import { DecisionPanel } from "../components/DecisionPanel.tsx";
import { DiagnosisPanel } from "../components/DiagnosisPanel.tsx";
import { LoadState, Notice } from "../components/Notice.tsx";
import { RoutingPanel } from "../components/RoutingPanel.tsx";
import { StatTile, StatRow } from "../components/StatTile.tsx";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { Timeline } from "../components/Timeline.tsx";
import { api } from "../lib/api.ts";
import { stepAnchor } from "../lib/evidence.ts";
import { count, scenarioTime, secs } from "../lib/format.ts";
import { href } from "../lib/router.ts";
import type { IncidentDetail } from "../lib/types.ts";
import { useResource } from "../lib/use-resource.ts";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long the step an evidence link jumped to stays marked before it fades back. */
const HIGHLIGHT_MS = 1400;

function AlertCard({ detail }: { detail: IncidentDetail }) {
  const a = detail.alert;
  return (
    <section className="panel">
      <dl className="facts">
        <dt>Target</dt>
        <dd className="mono">{a.target}</dd>
        <dt>Metric</dt>
        <dd>
          {a.metric} <span className="strong">{a.observed}</span> <span className="muted">(threshold {a.threshold})</span>
        </dd>
        <dt>Fired</dt>
        <dd>{scenarioTime(a.fired_at)}</dd>
      </dl>
      <p>{a.description}</p>
    </section>
  );
}

export function IncidentPage({ runId }: { runId: string }) {
  const load = useCallback(() => api.incident(runId), [runId]);
  const res = useResource(load, runId, (d) => (d.summary.status === "running" ? 1000 : null));
  const [highlight, setHighlight] = useState<string | null>(null);
  useEffect(() => {
    if (highlight === null) return;
    const t = setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => clearTimeout(t);
  }, [highlight]);

  const jump = (callId: string) => {
    setHighlight(null);
    // Next frame, so jumping to the same step twice replays the highlight.
    requestAnimationFrame(() => {
      setHighlight(callId);
      document.getElementById(stepAnchor(callId))?.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    });
  };

  const d = res.data;
  if (!d) return <LoadState error={res.error} loading />;
  const t = d.trace;

  return (
    <>
      <a className="back" href={href.incidents()}>
        ← Incidents
      </a>
      <header className="page-head">
        <h1>{d.alert.title}</h1>
        <StatusBadge status={d.summary.status} />
      </header>
      <p className="muted">
        <span className="mono">{d.summary.incident_id}</span> · {d.alert.severity} ·{" "}
        {d.summary.provider === "recorded" ? `recorded run of ${d.summary.model}` : d.summary.model}
      </p>
      {d.error ? <Notice tone="error">The run crashed: {d.error}</Notice> : null}
      {t ? (
        <StatRow>
          <StatTile label="Turns" value={t.totals.turns} />
          <StatTile label="Tool calls" value={t.totals.tool_calls} detail={`${t.totals.failed_tool_calls} failed`} />
          <StatTile label="Tokens" value={count(t.totals.input_tokens + t.totals.output_tokens)} detail={`${count(t.totals.input_tokens)} in / ${count(t.totals.output_tokens)} out`} />
          <StatTile
            label="Model time"
            value={secs(t.totals.model_latency_ms)}
            detail={d.summary.provider === "recorded" ? `as recorded · replayed in ${secs(t.totals.wall_ms)}` : `run took ${secs(t.totals.wall_ms)}`}
          />
        </StatRow>
      ) : null}
      <div className="split">
        <div>
          <AlertCard detail={d} />
          <section className="panel">
            <h2>Timeline</h2>
            <Timeline steps={d.steps} highlight={highlight} />
          </section>
        </div>
        <aside className="side">
          {t ? <DiagnosisPanel trace={t} onJump={jump} /> : <p className="muted">The agent is investigating…</p>}
          {t ? <RoutingPanel trace={t} /> : null}
          <DecisionPanel detail={d} onDecided={res.reload} />
        </aside>
      </div>
    </>
  );
}
