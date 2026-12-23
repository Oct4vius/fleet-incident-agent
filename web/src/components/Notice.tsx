import type { ReactNode } from "react";

export function Notice({ tone = "info", children }: { tone?: "info" | "error" | "warning"; children: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

/** What every data-backed view shows before its data arrives or when it fails. */
export function LoadState({ error, loading }: { error: string | null; loading: boolean }) {
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <p className="muted">Loading…</p>;
  return null;
}
