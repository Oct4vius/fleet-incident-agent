import { NewIncident } from "../components/NewIncident.tsx";
import { LoadState } from "../components/Notice.tsx";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { api } from "../lib/api.ts";
import { confidence, dateTime, humanize } from "../lib/format.ts";
import { href } from "../lib/router.ts";
import type { IncidentSummary } from "../lib/types.ts";
import { useResource } from "../lib/use-resource.ts";

const anyRunning = (list: IncidentSummary[]) => list.some((i) => i.status === "running");

export function IncidentsPage() {
  const incidents = useResource(api.incidents, "incidents", (list) => (anyRunning(list) ? 1500 : 10_000));
  const list = incidents.data ?? [];

  return (
    <>
      <header className="page-head">
        <h1>Incidents</h1>
      </header>
      <NewIncident busy={anyRunning(list)} />
      <LoadState error={incidents.error} loading={incidents.data === null} />
      {incidents.data && list.length === 0 ? <p className="muted">No incidents yet. Run the agent on an alert above.</p> : null}
      {list.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th>Status</th>
              <th>Incident</th>
              <th>Alert</th>
              <th>Root cause</th>
              <th className="num">Confidence</th>
              <th>Decision</th>
              <th>Started</th>
            </tr>
          </thead>
          <tbody>
            {list.map((i) => (
              <tr key={i.run_id} className="row-link">
                <td>
                  <StatusBadge status={i.status} />
                </td>
                <td className="mono">
                  <a href={href.incident(i.run_id)}>{i.incident_id}</a>
                </td>
                <td>
                  <a href={href.incident(i.run_id)}>{i.alert_title}</a>
                  <div className="muted small">
                    {i.severity} · {i.provider === "recorded" ? "recorded run" : i.model}
                  </div>
                </td>
                <td>{i.root_cause ? humanize(i.root_cause) : "–"}</td>
                <td className="num">{confidence(i.confidence)}</td>
                <td>{i.decision ?? "–"}</td>
                <td className="muted">{dateTime(i.started_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}
