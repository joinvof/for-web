// Search VOF Guard records for a user id, IP, email, username or invite code.
// Usage (on the droplet):
//   docker compose exec vof-guard node lookup.mjs 01MA10H9C3BDWXGDZSYYC32XZV
import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

const dir = process.env.LOG_DIR || "/data/logs";
const terms = process.argv.slice(2).map((t) => t.toLowerCase());
if (!terms.length) {
  console.error(
    "Usage: node lookup.mjs <user id | ip | email | username | invite code>",
  );
  process.exit(1);
}

const files = (await readdir(dir)).filter((f) => f.endsWith(".jsonl")).sort();
let hits = 0;
for (const f of files) {
  const rl = createInterface({ input: createReadStream(join(dir, f)) });
  for await (const line of rl) {
    const lower = line.toLowerCase();
    if (terms.every((t) => lower.includes(t))) {
      console.log(line);
      hits++;
    }
  }
}
console.error(`${hits} record(s) across ${files.length} day file(s)`);
