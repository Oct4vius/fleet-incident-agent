import { useState } from "react";
import { api } from "../lib/api.ts";
import { navigate, href } from "../lib/router.ts";
import { useResource } from "../lib/use-resource.ts";
import type { ProviderKind } from "../lib/types.ts";
import { Notice } from "./Notice.tsx";

/** Pick a scenario's alert and run the agent on it, with the local model or a recorded run. */
export function NewIncident({ busy }: { busy: boolean }) {
  const scenarios = useResource(api.scenarios, "scenarios");
  const health = useResource(api.health, "health", () => 15_000);
  const [scenarioId, setScenarioId] = useState("");
  const [provider, setProvider] = useState<ProviderKind>("recorded");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = scenarios.data ?? [];
  const chosen = list.find((s) => s.id === scenarioId) ?? list[0];
  const ollama = health.data?.ollama;
  const canRun = { recorded: chosen?.has_recording === true, ollama: ollama?.reachable === true };
  const effective: ProviderKind = canRun[provider] ? provider : canRun.recorded ? "recorded" : "ollama";

  const start = async () => {
    if (!chosen) return;
    setStarting(true);
    setError(null);
    try {
      const { run_id } = await api.startIncident(chosen.id, effective);
      navigate(href.incident(run_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStarting(false);
    }
  };

  return (
    <section className="panel">
      <h2>Run the agent on an alert</h2>
      <div className="form-row">
        <label className="field grow">
          <span>Alert</span>
          <select value={chosen?.id ?? ""} onChange={(e) => setScenarioId(e.target.value)}>
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {s.alert.incident_id} · {s.alert.title}
                {s.has_recording ? " · recorded run" : ""}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="field segmented">
          <legend>Model</legend>
          {(
            [
              ["recorded", "Recorded run"],
              ["ollama", `Local model${ollama ? ` (${ollama.model})` : ""}`],
            ] as const
          ).map(([kind, label]) => (
            <label key={kind} className={!canRun[kind] ? "is-disabled" : undefined}>
              <input type="radio" name="provider" checked={effective === kind} disabled={!canRun[kind]} onChange={() => setProvider(kind)} />
              {label}
            </label>
          ))}
        </fieldset>
        <button type="button" className="button button-primary" disabled={!chosen || busy || starting || !canRun[effective]} onClick={() => void start()}>
          {starting ? "Starting…" : "Run"}
        </button>
      </div>
      {busy ? <p className="muted small">An incident is running. One run at a time: the local GPU serves one model call at a time.</p> : null}
      {ollama && !ollama.reachable ? <p className="muted small">Local model unavailable: {ollama.detail}</p> : null}
      {error || scenarios.error ? <Notice tone="error">{error ?? scenarios.error}</Notice> : null}
    </section>
  );
}
