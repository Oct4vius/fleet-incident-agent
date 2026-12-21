import * as z from "zod";
import { Action, RootCause } from "../scenario/schema.ts";
import { checkActionTarget, READ_TOOL_NAMES } from "./common.ts";
import { defineTool, fail, ok } from "./tool.ts";

export const Evidence = z.object({
  tool: z.enum(READ_TOOL_NAMES).describe("The tool whose result contains this evidence."),
  ref: z
    .string()
    .min(1)
    .describe(
      "Exactly one id copied from that tool's result: a log id (log-006), a deploy id (dep-102), a robot id (AMR-027), or a metric point timestamp. Not a tool, metric or service name.",
    ),
  claim: z.string().min(1).max(300).describe("What this evidence shows."),
});

export const Diagnosis = z.object({
  root_cause: RootCause.describe(
    "Most likely root cause. Use insufficient_evidence when the data does not support any cause.",
  ),
  summary: z.string().min(1).max(600).describe("What happened and why, in at most 80 words."),
  evidence: z.array(Evidence).min(1).max(8).describe("1 to 8 items that support the root cause."),
  confidence: z.number().min(0).max(1).describe("Probability, from 0 to 1, that root_cause is right."),
  recommended_action: z
    .object({
      action: Action,
      target: z.string().min(1).describe("Service name or robot id; anything (e.g. none) for no_action."),
    })
    .describe("The single action you recommend."),
  needs_human: z.boolean().describe("true if a person should review before anything happens."),
  open_questions: z.array(z.string().min(1).max(200)).max(5).describe("What you could not confirm. Can be empty."),
});
export type Diagnosis = z.infer<typeof Diagnosis>;

export const submitDiagnosis = defineTool({
  name: "submit_diagnosis",
  kind: "final",
  description:
    "Submit your final diagnosis. This ends the investigation, so call it once, after you have gathered evidence. Every evidence item must point to a tool result you actually received.",
  input: Diagnosis,
  async run(diagnosis, { fleet }) {
    const { action, target } = diagnosis.recommended_action;
    const problem = await checkActionTarget(fleet, action, target);
    if (problem) return fail(`recommended_action: ${problem}`);
    return ok({ accepted: true });
  },
});
