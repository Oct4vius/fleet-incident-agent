// Integration test against the running Go simulator. It is skipped unless SIM_URL is set:
//   (cd sim && go run ./cmd/sim serve)   then   SIM_URL=http://127.0.0.1:8090 npm test
import { describe, expect, it } from "vitest";
import { loadAllScenarios, loadScenarioById } from "../scenario/load.ts";
import { fleetView } from "../test-support/fleet-view.ts";
import { FixtureData } from "./fixture-data.ts";
import { SimClient } from "./sim-client.ts";
import { SimulatorSource } from "./source.ts";

const url = process.env.SIM_URL;

describe.skipIf(!url)("the running fleet simulator", () => {
  const source = new SimulatorSource(new SimClient(url ?? ""));

  it("serves exactly the committed snapshot of every scenario", async () => {
    for (const scenario of await loadAllScenarios()) {
      const live = await source.withFleet(scenario, (fleet) => fleetView(fleet, scenario.world));
      expect(live, scenario.world.id).toBe(await fleetView(new FixtureData(scenario.world), scenario.world));
    }
  });

  it("pauses a robot when a person approves it, and nothing else", async () => {
    const scenario = await loadScenarioById("motor-fault-01");
    const paused = await source.execute(scenario, "pause_robot", "AMR-044");
    expect(paused).toEqual({ executed: true, detail: "Paused AMR-044 in the fleet simulator (state: paused)." });
    expect((await new SimClient(url ?? "").robot("AMR-044"))?.state).toBe("paused");
    expect((await source.execute(scenario, "rollback_deploy", "dep-801")).executed).toBe(false);
  });
});
