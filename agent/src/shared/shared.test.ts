import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readJsonFile, readJsonFileIfExists, toJsonText, writeJsonFile } from "./json-file.ts";
import { errorMessage, secs } from "./text.ts";

describe("json-file", () => {
  it("writes the repo's JSON layout and reads it back", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "json-")), "a.json");
    await writeJsonFile(path, { a: [1] });
    expect(await readJsonFile(path)).toEqual({ a: [1] });
    expect(toJsonText({ a: 1 })).toBe('{\n  "a": 1\n}\n');
  });

  it("returns null for a missing file only when asked to", async () => {
    const missing = join(tmpdir(), "does-not-exist-12345.json");
    expect(await readJsonFileIfExists(missing)).toBeNull();
    await expect(readJsonFile(missing)).rejects.toThrow();
  });

  it("still throws when a file exists but is not valid JSON", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "json-")), "bad.json");
    await writeFile(path, "{ not json", "utf8");
    await expect(readJsonFileIfExists(path)).rejects.toThrow(SyntaxError);
  });
});

describe("text", () => {
  it("formats errors and durations", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("plain")).toBe("plain");
    expect(secs(12345)).toBe("12.3s");
  });
});
