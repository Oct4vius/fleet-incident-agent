import * as z from "zod";
import { MetricName } from "../scenario/schema.ts";
import { list } from "./common.ts";
import { defineTool, fail, ok } from "./tool.ts";

export const WINDOWS = { "30m": 30, "1h": 60, "2h": 120 } as const;
const WINDOW_NAMES = Object.keys(WINDOWS) as (keyof typeof WINDOWS)[];
export const MAX_METRIC_POINTS = 60;

export const getMetrics = defineTool({
  name: "get_metrics",
  kind: "read",
  description:
    "Get a metric time series for a service or a robot over a window that ends now. Returns the points (timestamp and value), the unit, and min/max/first/last. get_incident lists which metrics each target has.",
  input: z.strictObject({
    target: z.string().min(1).describe("Service name or robot id, e.g. task-dispatcher or AMR-027."),
    metric: MetricName.describe("Metric name."),
    window: z.enum(WINDOW_NAMES).describe("How far back from now."),
  }),
  async run({ target, metric, window }, { fleet }) {
    const targets = await fleet.listMetricTargets();
    const available = targets[target];
    if (!available) {
      return fail(`No metrics for "${target}". Targets with metrics: ${list(Object.keys(targets))}.`);
    }
    const series = await fleet.getMetricSeries(target, metric);
    if (!series) {
      return fail(`No ${metric} metric for ${target}. Metrics for ${target}: ${list(available)}.`);
    }

    const now = await fleet.now();
    const from = new Date(Date.parse(now) - WINDOWS[window] * 60_000).toISOString().replace(".000Z", "Z");
    const inWindow = series.points.filter((p) => Date.parse(p.ts) >= Date.parse(from));
    const points = inWindow.slice(-MAX_METRIC_POINTS);
    const values = points.map((p) => p.value);

    return ok({
      target,
      metric,
      unit: series.unit,
      window,
      from,
      to: now,
      truncated: points.length < inWindow.length,
      points,
      summary:
        values.length === 0
          ? null
          : {
              min: Math.min(...values),
              max: Math.max(...values),
              first: values[0],
              last: values[values.length - 1],
            },
    });
  },
});
