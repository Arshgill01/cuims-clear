#!/usr/bin/env node
// Publish outputs/dist/cuims-clear-chrome-<version>.zip to the Chrome Web Store
// using the official Chrome Web Store API v2 (pure Node 22 fetch + crypto, zero deps).
//
// Authentication (in priority order):
//   1. GitHub OIDC / pre-minted token (recommended — zero stored private keys):
//        CWS_ACCESS_TOKEN         Short-lived token with scope https://www.googleapis.com/auth/chromewebstore
//   2. Service Account JSON (pure-Node RS256 JWT exchange):
//        CWS_SERVICE_ACCOUNT_JSON Service account JSON key linked in CWS Developer Dashboard -> Account
//   3. OAuth2 refresh token fallback:
//        CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN
//
// Always required (unless --dry-run):
//   CWS_PUBLISHER_ID   Publisher UUID from Chrome Web Store Developer Dashboard
// Optional:
//   CWS_ITEM_ID        Extension ID (defaults to CUIMS Clear's live ID)
//
// Usage:
//   node scripts/publish-cws.mjs [--dry-run] [--publish-type DEFAULT_PUBLISH|STAGED_PUBLISH|UPLOAD_ONLY] [--zip <path>]
import { createSign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const DEFAULT_ITEM_ID = "amlobigbjldbogimakmfndkdaekcdbkf";
const CWS_SCOPE = "https://www.googleapis.com/auth/chromewebstore";
const VALID_TYPES = new Set(["DEFAULT_PUBLISH", "STAGED_PUBLISH", "UPLOAD_ONLY"]);

export function parseArgs(argv) {
  const opts = { dryRun: false, publishType: "DEFAULT_PUBLISH", zip: "" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--publish-type") opts.publishType = String(argv[++i] || "DEFAULT_PUBLISH").toUpperCase();
    else if (arg === "--zip") opts.zip = path.resolve(argv[++i] || "");
  }
  if (!VALID_TYPES.has(opts.publishType)) {
    throw new Error(`Invalid --publish-type "${opts.publishType}". Choose DEFAULT_PUBLISH, STAGED_PUBLISH, or UPLOAD_ONLY.`);
  }
  return opts;
}

export function resolveConfig(env = process.env, opts = {}) {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "outputs/cuims-clear-chrome/manifest.json"), "utf8"));
  const version = manifest.version;
  const zipPath = opts.zip || path.join(ROOT, `outputs/dist/cuims-clear-chrome-${version}.zip`);
  const itemId = (env.CWS_ITEM_ID || DEFAULT_ITEM_ID).trim();
  const publisherId = (env.CWS_PUBLISHER_ID || "").trim();
  const accessToken = (env.CWS_ACCESS_TOKEN || "").trim();
  const serviceAccountJson = (env.CWS_SERVICE_ACCOUNT_JSON || "").trim();
  const clientId = (env.CWS_CLIENT_ID || "").trim();
  const clientSecret = (env.CWS_CLIENT_SECRET || "").trim();
  const refreshToken = (env.CWS_REFRESH_TOKEN || "").trim();

  let authMode = "none";
  if (accessToken) authMode = "oidc-access-token";
  else if (serviceAccountJson) authMode = "service-account";
  else if (clientId && clientSecret && refreshToken) authMode = "oauth2";

  const missing = [];
  if (!publisherId) missing.push("CWS_PUBLISHER_ID");
  if (authMode === "none") {
    missing.push("CWS_WIF_PROVIDER+CWS_SERVICE_ACCOUNT (or CWS_ACCESS_TOKEN / CWS_SERVICE_ACCOUNT_JSON / OAuth2)");
  }
  return { version, zipPath, itemId, publisherId, authMode, accessToken, serviceAccountJson, clientId, clientSecret, refreshToken, missing };
}

const b64url = (value) => Buffer.from(value).toString("base64url");

export function signServiceAccountJwt(sa, nowSec = Math.floor(Date.now() / 1000)) {
  if (!sa?.client_email || !sa?.private_key) {
    throw new Error("CWS_SERVICE_ACCOUNT_JSON must contain client_email and private_key.");
  }
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: CWS_SCOPE,
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const input = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(input);
  signer.end();
  const signature = signer.sign(sa.private_key, "base64url");
  return `${input}.${signature}`;
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${url}: ${JSON.stringify(json).slice(0, 600)}`);
  }
  return json;
}

async function getAccessToken(cfg) {
  if (cfg.authMode === "oidc-access-token") return cfg.accessToken;
  if (cfg.authMode === "service-account") {
    const sa = JSON.parse(cfg.serviceAccountJson);
    const assertion = signServiceAccountJwt(sa);
    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    });
    const data = await fetchJson("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!data.access_token) throw new Error("Service account token exchange succeeded without an access_token.");
    return data.access_token;
  }
  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    refresh_token: cfg.refreshToken,
    grant_type: "refresh_token",
  });
  const data = await fetchJson("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!data.access_token) throw new Error("OAuth2 token exchange succeeded without an access_token.");
  return data.access_token;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cfg = resolveConfig(process.env, opts);

  if (!existsSync(cfg.zipPath)) {
    console.error(`Chrome package not found: ${cfg.zipPath}. Run "npm run package" first.`);
    process.exit(1);
  }
  const zipBytes = readFileSync(cfg.zipPath);
  const base = `publishers/${cfg.publisherId || "<CWS_PUBLISHER_ID>"}/items/${cfg.itemId}`;
  const uploadUrl = `https://chromewebstore.googleapis.com/upload/v2/${base}:upload`;
  const statusUrl = `https://chromewebstore.googleapis.com/v2/${base}:fetchStatus`;
  const publishUrl = `https://chromewebstore.googleapis.com/v2/${base}:publish`;

  if (opts.dryRun) {
    console.log(`[dry-run] Chrome Web Store API v2 publish plan`);
    console.log(`  version:      ${cfg.version}`);
    console.log(`  package:      ${path.relative(ROOT, cfg.zipPath)} (${(zipBytes.length / 1024).toFixed(1)} KiB)`);
    console.log(`  itemId:       ${cfg.itemId}`);
    console.log(`  authMode:     ${cfg.authMode}`);
    console.log(`  publishType:  ${opts.publishType}`);
    console.log(`  uploadUrl:    ${uploadUrl}`);
    if (opts.publishType !== "UPLOAD_ONLY") console.log(`  publishUrl:   ${publishUrl}`);
    console.log(`  secrets:      ${cfg.missing.length ? `missing [${cfg.missing.join(", ")}]` : "all configured"}`);
    return;
  }

  if (cfg.missing.length) {
    console.error(`Missing Chrome Web Store credentials: ${cfg.missing.join(", ")}`);
    console.error("Configure them under GitHub Repo Settings -> Environments -> release. See docs/CI-CD.md.");
    process.exit(1);
  }

  console.log(`Authenticating with Chrome Web Store API v2 (${cfg.authMode})...`);
  const token = await getAccessToken(cfg);
  const auth = { authorization: `Bearer ${token}` };

  console.log(`Uploading ${path.basename(cfg.zipPath)} (${(zipBytes.length / 1024).toFixed(1)} KiB) to ${cfg.itemId}...`);
  const upload = await fetchJson(uploadUrl, {
    method: "POST",
    headers: { ...auth, "content-type": "application/zip" },
    body: zipBytes,
  });
  let state = upload.uploadState || "UNKNOWN";
  console.log(`Upload response: state=${state} crxVersion=${upload.crxVersion || cfg.version}`);

  for (let attempt = 0; state === "IN_PROGRESS" && attempt < 40; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const status = await fetchJson(statusUrl, { method: "GET", headers: auth });
    state = status.lastAsyncUploadState || state;
    console.log(`  polling upload status (${attempt + 1}/40): ${state}`);
  }
  if (state !== "SUCCEEDED") {
    throw new Error(`Chrome Web Store upload did not succeed (state=${state}): ${JSON.stringify(upload)}`);
  }

  if (opts.publishType === "UPLOAD_ONLY") {
    console.log(`Upload succeeded for v${cfg.version}. Skipping :publish (UPLOAD_ONLY).`);
    return;
  }

  console.log(`Submitting v${cfg.version} with publishType=${opts.publishType}...`);
  const pub = await fetchJson(publishUrl, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ publishType: opts.publishType }),
  });
  console.log(`Chrome Web Store submitted: state=${pub.state || "OK"}`);
  console.log(`Dashboard: https://chrome.google.com/webstore/devconsole`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error?.message || error);
    process.exit(1);
  });
}
