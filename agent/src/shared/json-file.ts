import { readFile, writeFile } from "node:fs/promises";

/** Parse a JSON file. Throws if it is missing or not valid JSON. */
export async function readJsonFile(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

/** Parse a JSON file, or null if it does not exist or cannot be read. */
export async function readJsonFileIfExists(path: string): Promise<unknown> {
  return readJsonFile(path).catch(() => null);
}

/** The one layout every JSON file in the repo uses: two-space indent and a final newline. */
export function toJsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await writeFile(path, toJsonText(value), "utf8");
}
