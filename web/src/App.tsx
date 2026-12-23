import { EvalsPage } from "./pages/EvalsPage.tsx";
import { IncidentPage } from "./pages/IncidentPage.tsx";
import { IncidentsPage } from "./pages/IncidentsPage.tsx";
import { href, type Route, useRoute } from "./lib/router.ts";

const NAV = [
  { label: "Incidents", to: href.incidents(), active: (r: Route) => r.page !== "evals" },
  { label: "Evals", to: href.evals(), active: (r: Route) => r.page === "evals" },
];

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case "incidents":
      return <IncidentsPage />;
    case "incident":
      return <IncidentPage key={route.runId} runId={route.runId} />;
    case "evals":
      return <EvalsPage file={route.file} compareWith={route.compareWith} />;
  }
}

export function App() {
  const route = useRoute();
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Fleet incident console</span>
        <nav className="nav">
          {NAV.map((n) => (
            <a key={n.label} href={n.to} className={n.active(route) ? "is-current" : undefined}>
              {n.label}
            </a>
          ))}
        </nav>
        <span className="topbar-note muted small">Synthetic data · local model</span>
      </header>
      <main className="main">
        <Page route={route} />
      </main>
    </div>
  );
}
