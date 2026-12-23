import { compactJson, count, previewJson, secs } from "../lib/format.ts";
import { stepAnchor } from "../lib/evidence.ts";
import type { TraceStep } from "../lib/types.ts";

type Step<K extends TraceStep["kind"]> = Extract<TraceStep, { kind: K }>;

function ModelTurn({ step }: { step: Step<"model_turn"> }) {
  return (
    <li className="step step-turn">
      <span className="step-turn-label">Turn {step.turn}</span>
      <span className="muted">
        {secs(step.latency_ms)} · {count(step.input_tokens)} in / {count(step.output_tokens)} out
      </span>
      {step.text.trim() ? <p className="step-text">{step.text.trim()}</p> : null}
    </li>
  );
}

function ToolCall({ step, highlighted }: { step: Step<"tool_call">; highlighted: boolean }) {
  const preview = previewJson(step.result);
  return (
    <li id={stepAnchor(step.call_id)} className={`step step-call${step.ok ? "" : " is-failed"}${highlighted ? " is-highlighted" : ""}`}>
      <div className="step-head">
        <span className="mono step-id">{step.call_id}</span>
        <span className="step-name">{step.name}</span>
        <span className={step.ok ? "muted" : "text-critical"}>{step.ok ? `${step.duration_ms} ms` : (step.failure ?? "failed")}</span>
      </div>
      <code className="step-args">{compactJson(step.arguments)}</code>
      {step.normalized.length > 0 ? <p className="muted small">Accepted after fixing: {step.normalized.join("; ")}</p> : null}
      <details>
        <summary>{step.ok ? "Result" : "Error the model saw"}</summary>
        <pre className="step-result">{preview.text}</pre>
      </details>
    </li>
  );
}

function Note({ text, tone }: { text: string; tone: "muted" | "warning" }) {
  return <li className={`step step-note text-${tone}`}>{text}</li>;
}

/** Every step of a run in order. New steps of a live run fade in (see .step in styles.css). */
export function Timeline({ steps, highlight }: { steps: readonly TraceStep[]; highlight: string | null }) {
  if (steps.length === 0) return <p className="muted">Waiting for the first model turn…</p>;
  return (
    <ol className="timeline">
      {steps.map((s, i) => {
        switch (s.kind) {
          case "model_turn":
            return <ModelTurn key={`turn-${s.turn}-${i}`} step={s} />;
          case "tool_call":
            return <ToolCall key={s.call_id} step={s} highlighted={highlight === s.call_id} />;
          case "skipped_call":
            return <Note key={`skip-${s.call_id}`} tone="warning" text={`${s.call_id} ${s.name} skipped: ${s.reason}`} />;
          case "reminder":
            return <Note key={`rem-${i}`} tone="muted" text={`Reminder sent: ${s.content}`} />;
        }
      })}
    </ol>
  );
}
