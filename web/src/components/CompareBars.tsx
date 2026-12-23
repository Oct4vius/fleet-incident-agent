import { pct, signedPoints } from "../lib/format.ts";

export interface CompareRow {
  name: string;
  a: number | null;
  b: number | null;
}

function Delta({ a, b }: { a: number | null; b: number | null }) {
  const text = signedPoints(a, b);
  if (text === null) return <span className="muted">–</span>;
  const d = (b ?? 0) - (a ?? 0);
  const dir = Math.abs(d) < 0.005 ? "flat" : d > 0 ? "up" : "down";
  const icon = { up: "▲", down: "▼", flat: "■" }[dir];
  return (
    <span className={`delta delta-${dir}`}>
      <span aria-hidden="true">{icon}</span> {text}
    </span>
  );
}

/** Two series per row (A then B, fixed colors), with the change in percentage points as text. */
export function CompareBars({ rows, labelA, labelB }: { rows: CompareRow[]; labelA: string; labelB: string }) {
  return (
    <div>
      <div className="legend">
        <span className="legend-item">
          <span className="swatch series-1" /> A · {labelA}
        </span>
        <span className="legend-item">
          <span className="swatch series-2" /> B · {labelB}
        </span>
      </div>
      <div className="bars" role="table" aria-label="Pass rate per scorer, A against B">
        {rows.map((r) => (
          <div className="bar-row bar-row-pair" role="row" key={r.name} title={`${r.name}: A ${pct(r.a)}, B ${pct(r.b)}`}>
            <span className="bar-name" role="rowheader">
              {r.name}
            </span>
            <span className="bar-pair" role="cell" aria-hidden="true">
              {(["a", "b"] as const).map((k, i) => (
                <span className="bar-track bar-track-thin" key={k}>
                  {r[k] == null ? null : <span className={`bar-fill series-${i + 1}`} style={{ width: `${(r[k] ?? 0) * 100}%` }} />}
                </span>
              ))}
            </span>
            <span className="bar-value" role="cell">
              {pct(r.a)} → {pct(r.b)}
            </span>
            <span className="bar-detail" role="cell">
              <Delta a={r.a} b={r.b} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
