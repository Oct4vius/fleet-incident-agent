import * as z from "zod";
import { type FleetBlock, MetricName, MetricSeries, Robot } from "../scenario/schema.ts";
import type { RobotQuery } from "./fleet-data.ts";

/** A request the simulator answered with an error, or did not answer. */
export class SimError extends Error {
  override name = "SimError";
  /** The HTTP status, or null if the simulator did not answer. */
  readonly status: number | null;

  constructor(message: string, status: number | null) {
    super(message);
    this.status = status;
  }
}

const Health = z.object({ ok: z.literal(true), scenario_id: z.string().nullable() });
const RobotList = z.object({ robots: z.array(Robot) });
const Telemetry = z.object({
  robot_id: z.string(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  metrics: z.partialRecord(MetricName, MetricSeries),
});
const ErrorBody = z.object({ error: z.string() });

export type RobotTelemetry = z.infer<typeof Telemetry>["metrics"];

/**
 * HTTP client for the Go fleet simulator (sim/internal/api). It only speaks HTTP and checks every
 * answer against the agent's schemas, so a simulator that drifts from them fails loudly here.
 */
export class SimClient {
  readonly #base: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;

  constructor(baseUrl: string, options: { fetch?: typeof fetch; timeoutMs?: number } = {}) {
    this.#base = baseUrl.replace(/\/+$/, "");
    this.#fetch = options.fetch ?? fetch;
    this.#timeoutMs = options.timeoutMs ?? 5_000;
  }

  get baseUrl(): string {
    return this.#base;
  }

  /** Which scenario is loaded, if any. */
  async health(): Promise<{ scenario_id: string | null }> {
    return Health.parse(await this.#request("GET", "/healthz"));
  }

  async load(scenarioId: string, now: string, fleet: FleetBlock): Promise<void> {
    await this.#request("POST", "/scenarios/load", { scenario_id: scenarioId, now, fleet });
  }

  async robots(q: RobotQuery): Promise<Robot[]> {
    const params = new URLSearchParams();
    if (q.zone !== null) params.set("zone", q.zone);
    if (q.state !== null) params.set("state", q.state);
    const query = params.size > 0 ? `?${params.toString()}` : "";
    return RobotList.parse(await this.#request("GET", `/robots${query}`)).robots;
  }

  /** undefined if the simulator has no such robot. */
  async robot(id: string): Promise<Robot | undefined> {
    const body = await this.#request("GET", `/robots/${encodeURIComponent(id)}`, undefined, { notFound: true });
    return body === undefined ? undefined : Robot.parse(body);
  }

  /** The robot's whole history window, every channel the fleet reports. undefined if no such robot. */
  async telemetry(id: string): Promise<RobotTelemetry | undefined> {
    const body = await this.#request("GET", `/robots/${encodeURIComponent(id)}/telemetry`, undefined, { notFound: true });
    return body === undefined ? undefined : Telemetry.parse(body).metrics;
  }

  async pause(id: string): Promise<Robot> {
    return Robot.parse(await this.#request("POST", `/robots/${encodeURIComponent(id)}/pause`));
  }

  async #request(method: string, path: string, body?: unknown, opts: { notFound?: boolean } = {}): Promise<unknown> {
    let res: Response;
    try {
      res = await this.#fetch(`${this.#base}${path}`, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (err) {
      throw new SimError(`Fleet simulator at ${this.#base} did not answer ${method} ${path}: ${String(err)}`, null);
    }
    const json: unknown = await res.json().catch(() => null);
    if (res.status === 404 && opts.notFound) return undefined;
    if (!res.ok) {
      const message = ErrorBody.safeParse(json).data?.error ?? `HTTP ${res.status}`;
      throw new SimError(`Fleet simulator: ${method} ${path}: ${message}`, res.status);
    }
    return json;
  }
}
