#!/usr/bin/env node
// Submit outputs/cuims-clear-firefox to Mozilla Add-ons (AMO) on the listed
// channel using pinned web-ext@10.8.0 and amo-metadata.json.
//
// Required environment variables (unless --dry-run):
//   AMO_JWT_ISSUER  JWT issuer from https://addons.mozilla.org/developers/addon/api/key/
//   AMO_JWT_SECRET  JWT secret
//
// Usage:
//   node scripts/publish-amo.mjs [--dry-run] [--channel listed|unlisted]
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const WEB_EXT_VERSION = "10.8.0";

export function parseArgs(argv) {
  const opts = { dryRun: false, channel: "listed" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--channel") opts.channel = String(argv[++i] || "listed");
  }
  if (!["listed", "unlisted"].includes(opts.channel)) {
    throw new Error(`Invalid --channel "${opts.channel}". Choose listed or unlisted.`);
  }
  return opts;
}

export function resolveConfig(env = process.env) {
  const sourceDir = path.join(ROOT, "outputs/cuims-clear-firefox");
  const metadataPath = path.join(sourceDir, "amo-metadata.json");
  const artifactsDir = path.join(ROOT, "outputs/dist/amo");
  const manifest = JSON.parse(readFileSync(path.join(sourceDir, "manifest.json"), "utf8"));
  const metadata = JSON.parse(readFileSync(metadataPath, "utf8"));
  const geckoId = manifest.browser_specific_settings?.gecko?.id || "";
  if (!geckoId) throw new Error("Firefox manifest is missing browser_specific_settings.gecko.id");
  if (!metadata.version?.license) throw new Error("amo-metadata.json is missing version.license");
  if (!metadata.version?.release_notes?.["en-US"]?.trim()) throw new Error("amo-metadata.json is missing version.release_notes.en-US");
  const approvalNotes = metadata.version?.approval_notes?.trim() || "";
  if (approvalNotes.length > 3000) {
    throw new Error(`amo-metadata.json version.approval_notes exceeds AMO's 3000-character limit (${approvalNotes.length})`);
  }
  const issuer = (env.AMO_JWT_ISSUER || "").trim();
  const secret = (env.AMO_JWT_SECRET || "").trim();
  const missing = [
    ["AMO_JWT_ISSUER", issuer],
    ["AMO_JWT_SECRET", secret],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
  return { version: manifest.version, geckoId, sourceDir, metadataPath, artifactsDir, issuer, secret, missing };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cfg = resolveConfig(process.env);
  if (!existsSync(cfg.sourceDir)) {
    console.error(`Firefox source directory missing: ${cfg.sourceDir}`);
    process.exit(1);
  }

  if (opts.dryRun) {
    console.log(`[dry-run] Firefox AMO publish plan (web-ext@${WEB_EXT_VERSION})`);
    console.log(`  version:      ${cfg.version}`);
    console.log(`  gecko.id:     ${cfg.geckoId}`);
    console.log(`  channel:      ${opts.channel}`);
    console.log(`  sourceDir:    ${path.relative(ROOT, cfg.sourceDir)}`);
    console.log(`  metadata:     ${path.relative(ROOT, cfg.metadataPath)}`);
    console.log(`  secrets:      ${cfg.missing.length ? `missing [${cfg.missing.join(", ")}]` : "all configured"}`);
    const lint = spawnSync("npx", ["--yes", `web-ext@${WEB_EXT_VERSION}`, "lint", "--source-dir", cfg.sourceDir, "--ignore-files", "amo-metadata.json"], { stdio: "inherit" });
    process.exit(lint.status ?? 1);
  }

  if (cfg.missing.length) {
    console.error(`Missing Firefox AMO secrets: ${cfg.missing.join(", ")}`);
    console.error("Add them under GitHub Repo Settings -> Environments -> release (or Actions Secrets). See docs/CI-CD.md.");
    process.exit(1);
  }

  mkdirSync(cfg.artifactsDir, { recursive: true });
  console.log(`Submitting CUIMS Clear v${cfg.version} (${cfg.geckoId}) to AMO (${opts.channel})...`);
  const args = [
    "--yes",
    `web-ext@${WEB_EXT_VERSION}`,
    "sign",
    "--source-dir",
    cfg.sourceDir,
    "--artifacts-dir",
    cfg.artifactsDir,
    "--channel",
    opts.channel,
    "--amo-metadata",
    cfg.metadataPath,
    "--ignore-files",
    "amo-metadata.json",
    "--approval-timeout",
    "0",
    "--no-input",
    "--api-key",
    cfg.issuer,
    "--api-secret",
    cfg.secret,
  ];
  const res = spawnSync("npx", args, { stdio: "inherit" });
  if (res.status !== 0) process.exit(res.status ?? 1);
  console.log(`AMO submission accepted for v${cfg.version}.`);
  console.log(`Dashboard: https://addons.mozilla.org/en-US/developers/addon/cuims-clear/versions`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main();
  } catch (error) {
    console.error(error?.message || error);
    process.exit(1);
  }
}
