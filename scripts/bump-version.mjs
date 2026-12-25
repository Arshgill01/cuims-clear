#!/usr/bin/env node
// Bumps the extension version cleanly across both manifests.
//   npm run bump -- 1.3.0
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const next = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(String(next || ""))) {
  console.error("Usage: npm run bump -- <X.Y.Z>");
  process.exit(1);
}

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
for (const build of ["firefox", "chrome"]) {
  const file = path.join(ROOT, `outputs/cuims-clear-${build}/manifest.json`);
  const data = JSON.parse(readFileSync(file, "utf8"));
  const prev = data.version;
  data.version = next;
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`${build}: ${prev} -> ${next}`);
}
console.log("Reminder: update outputs/cuims-clear-firefox/amo-metadata.json release_notes (and approval_notes if needed) before releasing.");
