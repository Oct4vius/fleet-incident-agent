import * as z from "zod";
import { Action } from "../scenario/schema.ts";
import { checkActionTarget } from "./common.ts";
import { defineTool, fail, ok } from "./tool.ts";

export const proposeAction = defineTool({
  name: "propose_action",
  kind: "proposal",
  description:
    "Record an action you recommend. This executes nothing: a human reviews proposals. Targets: a service name for restart_service, rollback_deploy and scale_up; a robot id for pause_robot and dispatch_technician; anything (e.g. none) for no_action.",
  input: z.strictObject({
    action: Action.describe("The action to propose."),
    target: z.string().min(1).describe("Service name or robot id the action applies to."),
    rationale: z.string().min(1).max(500).describe("Why, in one or two sentences, citing evidence ids."),
  }),
  async run({ action, target, rationale }, { fleet }) {
    const problem = await checkActionTarget(fleet, action, target);
    if (problem) return fail(problem);
    return ok({
      recorded: true,
      executed: false,
      action,
      target,
      rationale,
      note: "Proposal recorded. Nothing was executed.",
    });
  },
});
