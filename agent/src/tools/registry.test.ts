import { describe, expect, it } from "vitest";
import { FixtureData } from "../fleet/fixture-data.ts";
import { loadAllScenarios, loadScenarioById } from "../scenario/load.ts";
import { callOk, contextFor } from "../test-support/tool-context.ts";
import { READ_TOOL_NAMES } from "./common.ts";
import { executeToolCall, TOOLS, toModelTools, type ExecutedToolCall } from "./registry.ts";
import type { ToolContext } from "./tool.ts";

type Schema = Record<string, unknown>;

const errorOf = (call: ExecutedToolCall) => (call.result.ok ? null : call.result.error);

/** Visit every object schema inside a JSON Schema. */
function objectSchemas(node: unknown, path = "$"): { path: string; schema: Schema }[] {
  if (Array.isArray(node)) return node.flatMap((n, i) => objectSchemas(n, `${path}[${i}]`));
  if (node === null || typeof node !== "object") return [];
  const schema = node as Schema;
  const here = schema.type === "object" ? [{ path, schema }] : [];
  return [...here, ...Object.entries(schema).flatMap(([k, v]) => objectSchemas(v, `${path}.${k}`))];
}

describe("tool definitions sent to the model", () => {
  const defs = toModelTools();

  it("have unique, snake_case names", () => {
    const names = defs.map((d) => d.function.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });

  it("forbid extra properties and list every property as required, at every level", () => {
    for (const def of defs) {
      for (const { path, schema } of objectSchemas(def.function.parameters)) {
        const where = `${def.function.name} ${path}`;
        expect(schema.additionalProperties, where).toBe(false);
        expect([...((schema.required as string[] | undefined) ?? [])].sort(), where).toEqual(
          Object.keys(schema.properties as Schema).sort(),
        );
      }
    }
  });

  it("leave out the $schema URL and the long date-time regex", () => {
    const text = JSON.stringify(defs);
    expect(text).not.toContain("$schema");
    expect(text).toContain('"format":"date-time"');
    expect(text).not.toContain('"pattern":"^(?:(?:\\\\d\\\\d[2468]');
  });

  it("describe every argument", () => {
    for (const def of defs) {
      const props = def.function.parameters.properties as Record<string, Schema>;
      for (const [name, prop] of Object.entries(props)) {
        expect(prop.description, `${def.function.name}.${name}`).toBeTruthy();
      }
    }
  });

  it("include exactly one final tool, and the read tools that evidence may cite", () => {
    expect(TOOLS.filter((t) => t.kind === "final").map((t) => t.name)).toEqual(["submit_diagnosis"]);
    expect(TOOLS.filter((t) => t.kind === "read").map((t) => t.name)).toEqual([...READ_TOOL_NAMES]);
  });
});

describe("executeToolCall", () => {
  const ctx = contextFor();

  it("explains an unknown tool and lists the real ones", async () => {
    const call = await executeToolCall("delete_everything", {}, ctx);
    expect(call.failure).toBe("unknown_tool");
    expect(errorOf(call)).toMatch(/Available tools: get_incident/);
  });

  it("returns readable validation errors", async () => {
    const call = await executeToolCall("get_robot_status", { robot: "AMR-001" }, ctx);
    expect(call.failure).toBe("invalid_arguments");
    expect(errorOf(call)).toMatch(/^Invalid arguments for get_robot_status/);
  });

  it("reports nothing to normalize when the arguments are exactly right", async () => {
    const call = await executeToolCall("list_robots", { zone: null, state: null }, ctx);
    expect(call.normalized).toEqual([]);
  });

  it("accepts arguments sent as a JSON string", async () => {
    const call = await executeToolCall("get_robot_status", '{"robot_id":"AMR-001"}', ctx);
    expect(call.failure).toBeNull();
  });

  it("turns an exception inside a tool into a failed call instead of crashing the loop", async () => {
    const broken: ToolContext = {
      fleet: new Proxy({} as FixtureData, {
        get: () => () => Promise.reject(new Error("simulator unreachable")),
      }),
    };
    const call = await executeToolCall("get_robot_status", { robot_id: "AMR-001" }, broken);
    expect(call.failure).toBe("tool_crashed");
    expect(call.result).toEqual({ ok: false, error: "Tool get_robot_status failed: simulator unreachable" });
  });
});

describe("tools on the real scenario files", () => {
  it("return the scenario's data (bad-deploy-01)", async () => {
    const { world } = await loadScenarioById("bad-deploy-01");
    const ctx: ToolContext = { fleet: new FixtureData(world) };

    const deploys = await callOk<{ deploys: { id: string }[] }>(
      "list_recent_deploys",
      { service: "task-dispatcher", since: "2026-03-10T12:30:00Z" },
      ctx,
    );
    expect(deploys.deploys.map((d) => d.id)).toEqual(["dep-102"]);

    const errors = await callOk<{ logs: { id: string }[] }>(
      "query_logs",
      {
        service: "task-dispatcher",
        since: "2026-03-10T14:00:00Z",
        until: "2026-03-10T14:30:00Z",
        level: "error",
        contains: "TypeError",
        limit: 10,
      },
      ctx,
    );
    expect(errors.logs.map((l) => l.id)).toEqual(["log-012", "log-009", "log-006"]);

    const metric = await callOk("get_metrics", { target: "task-dispatcher", metric: "error_rate", window: "30m" }, ctx);
    expect(metric).toMatchObject({ summary: { first: 0.004, last: 0.18 } });
  });

  it("never reveal the expected answer, whatever the read tools are asked", async () => {
    for (const { world, expected } of await loadAllScenarios()) {
      const ctx: ToolContext = { fleet: new FixtureData(world) };
      const results: unknown[] = [
        await callOk("get_incident", { incident_id: world.alert.incident_id }, ctx),
        await callOk("list_recent_deploys", { service: null, since: "2000-01-01T00:00:00Z" }, ctx),
        await callOk("list_robots", { zone: null, state: null }, ctx),
      ];
      for (const svc of world.services) {
        results.push(
          await callOk(
            "query_logs",
            { service: svc.name, since: "2000-01-01T00:00:00Z", until: world.now, level: null, contains: null, limit: 50 },
            ctx,
          ),
        );
      }
      for (const topic of Object.keys(world.runbooks)) results.push(await callOk("get_runbook", { topic }, ctx));
      for (const robot of world.robots) results.push(await callOk("get_robot_status", { robot_id: robot.id }, ctx));

      const seen = JSON.stringify(results);
      expect(seen, world.id).not.toContain(expected.explanation);
      expect(seen, world.id).not.toContain('"root_cause"');
      // The scenario's id and title name the cause (e.g. "bad-deploy-01"); they are for humans only.
      expect(seen, world.id).not.toContain(world.id);
      expect(seen, world.id).not.toContain(world.title);
    }
  });
});
