import Fastify, { type FastifyInstance } from "fastify";
import * as z from "zod";
import type { LlmProvider } from "../llm/provider.ts";
import type { LoadedScenario } from "../scenario/load.ts";
import type { HealthResponse, ProviderKind, ScenarioSummary } from "./api-types.ts";
import { ConflictError, NotFoundError } from "./errors.ts";
import type { EvalStore } from "./evals.ts";
import type { IncidentStore } from "./incidents.ts";

export interface AppDeps {
  incidents: Pick<IncidentStore, "list" | "start" | "get" | "decide">;
  evals: Pick<EvalStore, "list" | "get" | "compare">;
  scenarios: () => Promise<LoadedScenario[]>;
  /** Scenario ids that have a recorded transcript. */
  recordings: () => Promise<Set<string>>;
  providerFor: (kind: ProviderKind, scenarioId: string) => Promise<LlmProvider>;
  ollamaStatus: () => Promise<HealthResponse["ollama"]>;
  fleet: HealthResponse["fleet"];
  logger?: boolean;
}

const StartBody = z.strictObject({
  scenario_id: z.string().min(1),
  provider: z.enum(["ollama", "recorded"]),
});
const DecisionBody = z.strictObject({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(500).nullable().default(null),
});

/** The HTTP API the console talks to. Everything is under /api. */
export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof NotFoundError) return reply.code(404).send({ error: err.message });
    if (err instanceof ConflictError) return reply.code(409).send({ error: err.message });
    if (err instanceof z.ZodError) return reply.code(400).send({ error: z.prettifyError(err) });
    app.log.error(err);
    return reply.code(500).send({ error: "Internal error" });
  });

  app.get("/api/health", async (): Promise<HealthResponse> => ({ ok: true, ollama: await deps.ollamaStatus(), fleet: deps.fleet }));

  app.get("/api/scenarios", async (): Promise<ScenarioSummary[]> => {
    const [scenarios, recorded] = await Promise.all([deps.scenarios(), deps.recordings()]);
    return scenarios
      .map(({ world }) => ({ id: world.id, alert: world.alert, has_recording: recorded.has(world.id) }))
      .sort((a, b) => a.alert.incident_id.localeCompare(b.alert.incident_id));
  });

  app.get("/api/incidents", () => deps.incidents.list());

  app.post("/api/incidents", async (req, reply) => {
    const body = StartBody.parse(req.body);
    const scenario = (await deps.scenarios()).find((s) => s.world.id === body.scenario_id);
    if (!scenario) throw new NotFoundError(`No scenario ${body.scenario_id}`);
    const provider = await deps.providerFor(body.provider, body.scenario_id);
    const runId = deps.incidents.start(scenario, provider, body.provider);
    return reply.code(202).send({ run_id: runId });
  });

  app.get<{ Params: { runId: string } }>("/api/incidents/:runId", (req) => deps.incidents.get(req.params.runId));

  app.post<{ Params: { runId: string } }>("/api/incidents/:runId/decision", (req) => {
    const body = DecisionBody.parse(req.body);
    return deps.incidents.decide(req.params.runId, body.decision, body.note || null);
  });

  app.get("/api/evals", () => deps.evals.list());
  app.get<{ Params: { file: string } }>("/api/evals/:file", (req) => deps.evals.get(req.params.file));
  app.get<{ Querystring: { a?: string; b?: string } }>("/api/compare", (req) => {
    const { a, b } = z.strictObject({ a: z.string().min(1), b: z.string().min(1) }).parse(req.query);
    return deps.evals.compare(a, b);
  });

  return app;
}
