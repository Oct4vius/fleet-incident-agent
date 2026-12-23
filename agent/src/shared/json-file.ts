import { readFile, writeFile } from "node:fs/promises";

/** Parse a JSON file. Throws if it is missing or not valid JSON. */
export async function readJsonFile(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

/** Parse a JSON file, or null if it cannot be read. A file that exists but is not valid JSON still throws. */
export async function readJsonFileIfExists(path: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    return null;
  }
  return JSON.parse(text) as unknown;
}

/** The one layout every JSON file in the repo uses: two-space indent and a final newline. */
export function toJsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await writeFile(path, toJsonText(value), "utf8");
}
