import { useSyncExternalStore } from "react";

export type Route =
  | { page: "incidents" }
  | { page: "incident"; runId: string }
  | { page: "evals"; file: string | null; compareWith: string | null };

/** Hash routes, matched in order. Add a page by adding a row. */
const ROUTES: { pattern: RegExp; build: (m: RegExpMatchArray, params: URLSearchParams) => Route }[] = [
  { pattern: /^#\/incidents\/([^/?]+)/, build: (m) => ({ page: "incident", runId: decodeURIComponent(m[1] ?? "") }) },
  {
    pattern: /^#\/evals/,
    build: (_m, p) => ({ page: "evals", file: p.get("file"), compareWith: p.get("compare") }),
  },
];

export function parseRoute(hash: string): Route {
  const params = new URLSearchParams(hash.split("?")[1] ?? "");
  for (const r of ROUTES) {
    const m = hash.match(r.pattern);
    if (m) return r.build(m, params);
  }
  return { page: "incidents" };
}

export const href = {
  incidents: () => "#/",
  incident: (runId: string) => `#/incidents/${encodeURIComponent(runId)}`,
  evals: (file?: string | null, compareWith?: string | null) => {
    const p = new URLSearchParams();
    if (file) p.set("file", file);
    if (compareWith) p.set("compare", compareWith);
    const s = p.toString();
    return s ? `#/evals?${s}` : "#/evals";
  },
};

const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}

export const navigate = (to: string) => {
  window.location.hash = to;
};
