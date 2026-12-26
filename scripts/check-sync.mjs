#!/usr/bin/env node
// Fast static parity and integrity gate for both MV3 extension builds:
// - outputs/cuims-clear-chrome matches outputs/cuims-clear-firefox (zero sync drift)
// - both manifests declare the same version
// - Chrome service-worker.js importScripts mirrors Firefox background.scripts
// - every script/stylesheet referenced by popup.html and both manifests exists
// - amo-metadata.json is valid JSON with license and release notes
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const FF = path.join(ROOT, "outputs/cuims-clear-firefox");
const CH = path.join(ROOT, "outputs/cuims-clear-chrome");

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const readText = (file) => readFileSync(file, "utf8");

// 1. Run sync in check mode: compare files listed in sync-chrome-build.sh directly
//    so this check is read-only and never dirties a developer's working tree.
const syncScript = readText(path.join(ROOT, "scripts/sync-chrome-build.sh"));
const loopMatch = syncScript.match(/for f in ([\s\S]*?); do/);
assert.ok(loopMatch, "Could not parse shared file list from scripts/sync-chrome-build.sh");
const sharedFiles = loopMatch[1]
  .replace(/\\\n/g, " ")
  .trim()
  .split(/\s+/)
  .filter(Boolean);

const drifted = [];
for (const file of [...sharedFiles, "fonts/kalam-regular.woff2", "fonts/kalam-bold.woff2", "fonts/OFL-Kalam.txt", "icons/icon.svg"]) {
  const ffPath = path.join(FF, file);
  const chPath = path.join(CH, file);
  assert.ok(existsSync(ffPath), `Firefox source missing shared file: ${file}`);
  if (!existsSync(chPath) || !readFileSync(ffPath).equals(readFileSync(chPath))) drifted.push(file);
}
if (drifted.length) {
  console.error(`Chrome build is out of sync with Firefox source (${drifted.length} file(s)):`);
  for (const file of drifted) console.error(`  - ${file}`);
  console.error("Run: npm run sync");
  process.exit(1);
}

// 2. Manifest version parity & content-script file existence.
const ffManifest = readJson(path.join(FF, "manifest.json"));
const chManifest = readJson(path.join(CH, "manifest.json"));
assert.equal(ffManifest.version, chManifest.version, `Manifest version mismatch: Firefox ${ffManifest.version} vs Chrome ${chManifest.version}`);
assert.match(ffManifest.version, /^\d+\.\d+\.\d+$/, `Manifest version must be semver X.Y.Z, got ${ffManifest.version}`);

for (const [label, dir, manifest] of [["firefox", FF, ffManifest], ["chrome", CH, chManifest]]) {
  for (const cs of manifest.content_scripts || []) {
    for (const file of [...(cs.js || []), ...(cs.css || [])]) {
      assert.ok(existsSync(path.join(dir, file)), `${label} manifest references missing content script/css: ${file}`);
    }
  }
  for (const icon of Object.values(manifest.icons || {})) {
    assert.ok(existsSync(path.join(dir, icon)), `${label} manifest references missing icon: ${icon}`);
  }
  const popupHtml = readText(path.join(dir, manifest.action.default_popup));
  for (const [, href] of popupHtml.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/gi)) {
    if (/^https?:\/\//i.test(href)) continue;
    assert.ok(existsSync(path.join(dir, href)), `${label} popup.html references missing asset: ${href}`);
  }
}

// 3. Chrome service-worker.js importScripts mirrors Firefox background.scripts.
const swText = readText(path.join(CH, "service-worker.js"));
const swMatch = swText.match(/importScripts\(([\s\S]*?)\)/);
assert.ok(swMatch, "Chrome service-worker.js missing importScripts(...)");
const swScripts = [...swMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
assert.deepEqual(swScripts, ffManifest.background.scripts, "Chrome service-worker.js importScripts must match Firefox background.scripts");
for (const file of swScripts) {
  assert.ok(existsSync(path.join(FF, file)), `Firefox background script missing: ${file}`);
  assert.ok(existsSync(path.join(CH, file)), `Chrome service-worker script missing: ${file}`);
}

// 4. AMO metadata sanity (including Mozilla API field limits).
const amo = readJson(path.join(FF, "amo-metadata.json"));
assert.ok(amo.version?.license, "amo-metadata.json missing version.license");
assert.ok(amo.version?.release_notes?.["en-US"]?.trim(), "amo-metadata.json missing version.release_notes.en-US");
const approvalNotes = amo.version?.approval_notes?.trim() || "";
assert.ok(approvalNotes, "amo-metadata.json missing version.approval_notes");
assert.ok(approvalNotes.length <= 3000, `amo-metadata.json version.approval_notes exceeds AMO's 3000-char limit (${approvalNotes.length})`);
const summary = amo.summary?.["en-US"]?.trim() || "";
assert.ok(summary.length <= 250, `amo-metadata.json summary.en-US exceeds AMO's 250-char limit (${summary.length})`);

// 5. Optional git diff whitespace check when inside a git checkout.
if (process.argv.includes("--diff-check")) {
  execFileSync("git", ["diff", "--check", "--", ".", ":!tests/fixtures", ":!outputs/dist"], { cwd: ROOT, stdio: "inherit" });
}

console.log(`check:sync OK — v${ffManifest.version} (${sharedFiles.length} shared files, ${swScripts.length} background scripts in parity)`);
