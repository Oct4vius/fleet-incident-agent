import type { LoadedScenario } from "../scenario/load.ts";
import type { Action, ScenarioWorld } from "../scenario/schema.ts";
import { FixtureData } from "./fixture-data.ts";
import type { FleetData } from "./fleet-data.ts";
import type { SimClient } from "./sim-client.ts";
import { SimFleetData } from "./sim-data.ts";

/** Where an incident run reads the fleet from. */
export interface FleetSource {
  /** "snapshot": the committed simulator output in data/fleet/. "simulator": the running simulator. */
  readonly kind: "snapshot" | "simulator";
  /** Run fn against the scenario's fleet. */
  withFleet<T>(scenario: LoadedScenario, fn: (fleet: FleetData) => Promise<T>): Promise<T>;
}

/** What happened when a person approved an action. */
export interface Execution {
  executed: boolean;
  detail: string;
}

/** Carries out an approved action. Only the fleet simulator is ever touched. */
export interface ActionExecutor {
  execute(scenario: LoadedScenario, action: Action, target: string): Promise<Execution>;
}

/** Reads the committed snapshot. Nothing can be executed: there is no simulator to act on. */
export const snapshotSource: FleetSource & ActionExecutor = {
  kind: "snapshot",
  withFleet: (scenario, fn) => fn(new FixtureData(scenario.world)),
  execute: () =>
    Promise.resolve({ executed: false, detail: "No fleet simulator is connected, so the decision was recorded and nothing ran." }),
};

/** The world without its robots, so a SimFleetData cannot fall back to snapshot robot data. */
export function withoutRobots(world: ScenarioWorld): ScenarioWorld {
  const robots = new Set(world.robots.map((r) => r.id));
  return {
    ...world,
    robots: [],
    metrics: Object.fromEntries(Object.entries(world.metrics).filter(([target]) => !robots.has(target))),
  };
}

/** Runs one task at a time, in the order they were queued. */
class Serial {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(fn);
    this.#tail = result.catch(() => undefined);
    return result;
  }
}

type SimActions = Pick<SimClient, "health" | "load" | "pause">;
type Executable = (sim: SimActions, target: string) => Promise<string>;

/** The actions the simulator can carry out. Add one here to make it executable. */
const EXECUTABLE: Partial<Record<Action, Executable>> = {
  pause_robot: async (sim, target) => {
    const robot = await sim.pause(target);
    return `Paused ${robot.id} in the fleet simulator (state: ${robot.state}).`;
  },
};

/**
 * The running Go simulator. It holds one scenario at a time, so every run and every action
 * is serialized and starts by loading its own scenario.
 */
export class SimulatorSource implements FleetSource, ActionExecutor {
  readonly kind = "simulator";
  readonly #sim: SimClient;
  readonly #serial = new Serial();

  constructor(sim: SimClient) {
    this.#sim = sim;
  }

  withFleet<T>(scenario: LoadedScenario, fn: (fleet: FleetData) => Promise<T>): Promise<T> {
    return this.#serial.run(async () => {
      await this.#load(scenario);
      return fn(new SimFleetData(new FixtureData(withoutRobots(scenario.world)), this.#sim));
    });
  }

  execute(scenario: LoadedScenario, action: Action, target: string): Promise<Execution> {
    const run = EXECUTABLE[action];
    if (!run) {
      return Promise.resolve({
        executed: false,
        detail: `The fleet simulator cannot ${action.replaceAll("_", " ")}; the decision was recorded and nothing ran.`,
      });
    }
    return this.#serial.run(async () => {
      if ((await this.#sim.health()).scenario_id !== scenario.world.id) await this.#load(scenario);
      return { executed: true, detail: await run(this.#sim, target) };
    });
  }

  async #load(scenario: LoadedScenario): Promise<void> {
    if (!scenario.fleet) throw new Error(`Scenario ${scenario.world.id} has no fleet block to load into the simulator`);
    await this.#sim.load(scenario.world.id, scenario.world.now, scenario.fleet);
  }
}
