// Regenerate the results tables in README.md from the committed eval result files they name.
// Usage: npm run readme:results
import { writeFile } from "node:fs/promises";
import { README_PATH, readmeWithResults } from "../eval/readme-file.ts";
import { failWith } from "./common.ts";

const { current, expected } = await readmeWithResults().catch(failWith);
if (current === expected) {
  console.log("README results are up to date");
} else {
  await writeFile(README_PATH, expected, "utf8");
  console.log("README results regenerated");
}
