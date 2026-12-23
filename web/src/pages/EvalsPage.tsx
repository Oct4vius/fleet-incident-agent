import { useCallback } from "react";
import { CompareBars } from "../components/CompareBars.tsx";
import { LoadState } from "../components/Notice.tsx";
import { PassRateBars } from "../components/PassRateBars.tsx";
import { StatRow, StatTile } from "../components/StatTile.tsx";
import { api } from "../lib/api.ts";
import { count, dateTime, pct, secs } from "../lib/format.ts";
import { href, navigate } from "../lib/router.ts";
import type { EvalDetail, EvalFileSummary } from "../lib/types.ts";
import { useResource } from "../lib/use-resource.ts";

const runName = (e: EvalFileSummary) => `${e.label} (${e.prompt_version})`;

function ResultList({ list, selected }: { list: EvalFileSummary[]; selected: string | null }) {
  return (
    <nav className="result-list" aria-label="Eval results">
      {list.map((e) => (
        <a key={e.file} href={href.evals(e.file)} className={e.file === selected ? "is-current" : undefined} aria-current={e.file === selected ? "page" : undefined}>
          <span className="strong">{e.label}</span>
          <span className="muted small">
            {dateTime(e.started_at)} · prompt {e.prompt_version} · {e.summary.cases} cases × {e.repeat}
          </span>
          <span className="result-rate">{pct(e.summary.run_pass_rate)}</span>
        </a>
      ))}
    </nav>
  );
}

function ResultDetail({ detail }: { detail: EvalDetail }) {
  const s = detail.result.summary;
  const rows = Object.entries(s.scorers).map(([name, sc]) => ({
    name,
    rate: sc.rate,
    detail: sc.applicable ? `${sc.passed}/${sc.applicable}` : "not applicable",
  }));
  return (
    <>
      <StatRow>
        <StatTile label="Runs passed" value={pct(s.run_pass_rate)} detail={`${s.runs_passed}/${s.runs} runs · ${s.cases_always_passed}/${s.cases} cases every run`} />
        <StatTile label="Without a diagnosis" value={s.failed_runs} detail={`of ${s.runs} runs`} />
        <StatTile label="Brier score" value={s.calibration.brier?.toFixed(3) ?? "n/a"} detail={`lower is better · ${s.calibration.n} diagnoses`} />
        <StatTile
          label="Tokens per run"
          value={detail.tokens_per_run ? count(detail.tokens_per_run.input + detail.tokens_per_run.output) : "n/a"}
          detail={detail.tokens_per_run ? `${count(detail.tokens_per_run.input)} in / ${count(detail.tokens_per_run.output)} out` : null}
        />
        <StatTile label="Latency per run" value={`p50 ${secs(detail.latency_ms.p50)}`} detail={`p95 ${secs(detail.latency_ms.p95)}`} />
      </StatRow>
      <section className="panel">
        <h2>Pass rate per scorer</h2>
        <PassRateBars rows={rows} />
      </section>
      <section className="panel">
        <h2>Cases</h2>
        <table className="table table-compact">
          <thead>
            <tr>
              <th>Case</th>
              <th className="num">Passed</th>
            </tr>
          </thead>
          <tbody>
            {s.per_case.map((c) => (
              <tr key={c.case_id}>
                <td className="mono">{c.case_id}</td>
                <td className={`num ${c.passed === c.runs ? "text-good" : c.passed === 0 ? "text-critical" : ""}`}>
                  {c.passed}/{c.runs}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function Comparison({ a, b }: { a: string; b: string }) {
  const load = useCallback(() => api.compare(a, b), [a, b]);
  const res = useResource(load, `${a}|${b}`);
  const c = res.data;
  if (!c) return <LoadState error={res.error} loading />;
  return (
    <section className="panel">
      <h2>Compare</h2>
      {c.changed.length > 0 ? (
        <p className="muted small">What changed: {c.changed.join(" · ")}</p>
      ) : (
        <p className="muted small">Same settings: any difference is run-to-run noise.</p>
      )}
      <CompareBars
        labelA={runName(c.a)}
        labelB={runName(c.b)}
        rows={[{ name: "runs passed", a: c.a.summary.run_pass_rate, b: c.b.summary.run_pass_rate }, ...c.scorers.map((s) => ({ name: s.scorer, a: s.a, b: s.b }))]}
      />
      <div className="columns">
        {(
          [
            ["Improved", c.improved, "text-good"],
            ["Regressed", c.regressed, "text-critical"],
          ] as const
        ).map(([title, cases, tone]) => (
          <div key={title}>
            <h3>
              {title} ({cases.length})
            </h3>
            {cases.length === 0 ? (
              <p className="muted small">none</p>
            ) : (
              <ul className="plain">
                {cases.map((x) => (
                  <li key={x.case_id}>
                    <span className="mono">{x.case_id}</span>{" "}
                    <span className={tone}>
                      {x.a.passed}/{x.a.runs} → {x.b.passed}/{x.b.runs}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function EvalsPage({ file, compareWith }: { file: string | null; compareWith: string | null }) {
  const list = useResource(api.evals, "evals");
  const files = list.data ?? [];
  const selected = file ?? files[0]?.file ?? null;
  const loadDetail = useCallback(() => (selected ? api.evalDetail(selected) : Promise.resolve(null)), [selected]);
  const detail = useResource(loadDetail, selected ?? "none");

  return (
    <>
      <header className="page-head">
        <h1>Evals</h1>
        <span className="muted small">Committed results from evals/results. The console reads them; it never runs an eval.</span>
      </header>
      <LoadState error={list.error} loading={list.data === null} />
      <div className="split split-evals">
        <ResultList list={files} selected={selected} />
        <div>
          {selected ? (
            <label className="field inline">
              <span>Compare with</span>
              <select value={compareWith ?? ""} onChange={(e) => navigate(href.evals(selected, e.target.value || null))}>
                <option value="">nothing</option>
                {files
                  .filter((f) => f.file !== selected)
                  .map((f) => (
                    <option key={f.file} value={f.file}>
                      {runName(f)} · {dateTime(f.started_at)}
                    </option>
                  ))}
              </select>
            </label>
          ) : null}
          {selected && compareWith ? <Comparison a={compareWith} b={selected} /> : null}
          {detail.data ? <ResultDetail detail={detail.data} /> : <LoadState error={detail.error} loading={selected !== null} />}
        </div>
      </div>
    </>
  );
}
