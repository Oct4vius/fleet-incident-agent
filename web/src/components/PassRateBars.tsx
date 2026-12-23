import { pct } from "../lib/format.ts";

export interface RateRow {
  name: string;
  rate: number | null;
  detail: string;
}

/**
 * One series: horizontal bars on a shared 0-100% scale, value in text beside each bar.
 * Rows with no applicable runs show "n/a" and no bar, so absence is not drawn as zero.
 */
export function PassRateBars({ rows }: { rows: RateRow[] }) {
  return (
    <div className="bars" role="table" aria-label="Pass rate per scorer">
      {rows.map((r) => (
        <div className="bar-row" role="row" key={r.name} title={`${r.name}: ${r.detail}`}>
          <span className="bar-name" role="rowheader">
            {r.name}
          </span>
          <span className="bar-track" role="cell" aria-hidden="true">
            {r.rate == null ? null : <span className="bar-fill series-1" style={{ width: `${r.rate * 100}%` }} />}
          </span>
          <span className="bar-value" role="cell">
            {pct(r.rate)}
          </span>
          <span className="bar-detail muted" role="cell">
            {r.detail}
          </span>
        </div>
      ))}
    </div>
  );
}
