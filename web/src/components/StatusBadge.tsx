import type { IncidentStatus } from "../lib/types.ts";

/** Status always pairs an icon and a label with its color, so it never relies on color alone. */
const STATUS: Record<IncidentStatus, { label: string; icon: string }> = {
  running: { label: "Running", icon: "◌" },
  needs_human: { label: "Needs human", icon: "!" },
  resolved: { label: "Resolved", icon: "✓" },
  failed: { label: "Failed", icon: "✕" },
};

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const s = STATUS[status];
  return (
    <span className={`badge badge-${status}`}>
      <span className="badge-icon" aria-hidden="true">
        {s.icon}
      </span>
      {s.label}
    </span>
  );
}
