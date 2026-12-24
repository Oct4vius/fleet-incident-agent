import { describe, expect, it } from "vitest";
import { loadScenarioById } from "../scenario/load.ts";
import type { SimClient } from "./sim-client.ts";
import { SimulatorSource, snapshotSource } from "./source.ts";

/** A simulator client that records what it was asked, and is slow to load. */
function recordingSim() {
  const log: string[] = [];
  let loaded: string | null = null;
  const sim = {
    health: () => Promise.resolve({ scenario_id: loaded }),
    load: async (id: string) => {
      log.push(`load ${id}`);
      await new Promise((r) => setTimeout(r, 5));
      loaded = id;
    },
    pause: (id: string) => {
      log.push(`pause ${id}`);
      return Promise.resolve({ id, zone: "B", state: "paused" as const, battery_pct: 70, error_codes: [], position: { x: 1, y: 1 }, current_task: null });
    },
    robots: () => Promise.resolve([]),
    robot: () => Promise.resolve(undefined),
    telemetry: () => Promise.resolve(undefined),
  };
  return { sim: sim as unknown as SimClient, log };
}

describe("snapshotSource", () => {
  it("never executes anything", async () => {
    const scenario = await loadScenarioById("motor-fault-01");
    expect(await snapshotSource.execute(scenario, "pause_robot", "AMR-044")).toMatchObject({ executed: false });
  });
});

describe("SimulatorSource", () => {
  it("loads each run's own scenario, one run at a time", async () => {
    const { sim, log } = recordingSim();
    const source = new SimulatorSource(sim);
    const [a, b] = await Promise.all(["bad-deploy-01", "motor-fault-01"].map((id) => loadScenarioById(id)));
    await Promise.all([
      source.withFleet(a!, () => Promise.resolve(void log.push("run a"))),
      source.withFleet(b!, () => Promise.resolve(void log.push("run b"))),
    ]);
    expect(log).toEqual(["load bad-deploy-01", "run a", "load motor-fault-01", "run b"]);
  });

  it("executes only the actions the simulator supports, reloading the scenario if another one is loaded", async () => {
    const { sim, log } = recordingSim();
    const source = new SimulatorSource(sim);
    const scenario = await loadScenarioById("motor-fault-01");
    expect(await source.execute(scenario, "pause_robot", "AMR-044")).toEqual({
      executed: true,
      detail: "Paused AMR-044 in the fleet simulator (state: paused).",
    });
    expect(await source.execute(scenario, "pause_robot", "AMR-044")).toMatchObject({ executed: true });
    expect(log).toEqual(["load motor-fault-01", "pause AMR-044", "pause AMR-044"]);
    expect(await source.execute(scenario, "restart_service", "task-dispatcher")).toEqual({
      executed: false,
      detail: "The fleet simulator cannot run restart_service; the decision was recorded and nothing ran.",
    });
  });

  it("keeps working after a run fails", async () => {
    const { sim } = recordingSim();
    const source = new SimulatorSource(sim);
    const scenario = await loadScenarioById("bad-deploy-01");
    await expect(source.withFleet(scenario, () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await source.withFleet(scenario, () => Promise.resolve("ok"))).toBe("ok");
  });
});
