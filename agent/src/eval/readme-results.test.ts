import { describe, expect, it } from "vitest";
import { readmeWithResults } from "./readme-file.ts";
import { blockSources, renderBlocks } from "./readme-results.ts";
import type { EvalResult } from "./result.ts";

describe("README results", () => {
  it("match the committed result files they name (run npm run readme:results after changing either)", async () => {
    const { current, expected } = await readmeWithResults();
    expect(blockSources(current).length).toBeGreaterThan(0);
    expect(current).toBe(expected);
  });

  it("keeps two empty blocks apart", () => {
    const text = "<!-- results:history a.json -->\n<!-- /results -->\nmiddle\n<!-- results:history b.json -->\n<!-- /results -->";
    expect(blockSources(text)).toEqual([["a.json"], ["b.json"]]);
  });

  it("refuses an unknown block kind", () => {
    const text = "<!-- results:nope evals/results/x.json -->\nold\n<!-- /results -->";
    expect(() => renderBlocks(text, () => ({}) as EvalResult)).toThrow(/Unknown results block "nope"/);
  });
});
