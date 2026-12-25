#!/usr/bin/env node
// Discovers installed Chrome and Firefox binaries across macOS and Linux,
// fails loudly if a required browser is missing, and runs a command with
// CHROME_BIN / FIREFOX_BIN exported.
//   node scripts/run-browsers.mjs [--browser chrome|firefox|both] -- <cmd> [args...]
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

const FIREFOX_CANDIDATES = [
  process.env.FIREFOX_BIN,
  "/Applications/Firefox.app/Contents/MacOS/firefox",
  "/usr/bin/firefox",
  "/usr/bin/firefox-esr",
];

export function findBrowser(kind) {
  const list = kind === "firefox" ? FIREFOX_CANDIDATES : CHROME_CANDIDATES;
  return list.find((candidate) => candidate && existsSync(candidate)) || "";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let mode = "both";
  const sep = args.indexOf("--");
  const flagArgs = sep >= 0 ? args.slice(0, sep) : [];
  const cmdArgs = sep >= 0 ? args.slice(sep + 1) : args;
  for (let i = 0; i < flagArgs.length; i += 1) {
    if (flagArgs[i] === "--browser") mode = flagArgs[++i] || "both";
  }
  if (!cmdArgs.length) {
    console.error("Usage: node scripts/run-browsers.mjs [--browser chrome|firefox|both] -- <cmd> [args...]");
    process.exit(1);
  }
  const env = { ...process.env };
  const needChrome = mode === "both" || mode === "chrome";
  const needFirefox = mode === "both" || mode === "firefox";
  if (needChrome) {
    const bin = findBrowser("chrome");
    if (!bin) {
      console.error("Chrome binary not found. Install Chrome or set CHROME_BIN.");
      process.exit(1);
    }
    env.CHROME_BIN = bin;
  } else {
    delete env.CHROME_BIN;
  }
  if (needFirefox) {
    const bin = findBrowser("firefox");
    if (!bin) {
      console.error("Firefox binary not found. Install Firefox or set FIREFOX_BIN.");
      process.exit(1);
    }
    env.FIREFOX_BIN = bin;
  } else {
    delete env.FIREFOX_BIN;
  }
  const res = spawnSync(cmdArgs[0], cmdArgs.slice(1), { stdio: "inherit", env });
  process.exit(res.status ?? 1);
}
