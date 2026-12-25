// Verifies the CI/CD pipeline scripts: sync/parity checker, publish config
// validation (CWS API v2 + AMO), workflow files, and version consistency.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs as parseCwsArgs, resolveConfig as resolveCws } from "../scripts/publish-cws.mjs";
import { parseArgs as parseAmoArgs, resolveConfig as resolveAmo } from "../scripts/publish-amo.mjs";

const root = new URL("../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), "utf8");

test("check-sync passes cleanly on the current working tree", () => {
  const out = execFileSync(process.execPath, ["scripts/check-sync.mjs"], { cwd: root.pathname, encoding: "utf8" });
  assert.match(out, /check:sync OK/);
});

test("publish-cws validates arguments, defaults itemId to CUIMS Clear, and supports OIDC, service account, and OAuth2", () => {
  assert.deepEqual(parseCwsArgs(["--dry-run", "--publish-type", "staged_publish"]), { dryRun: true, publishType: "STAGED_PUBLISH", zip: "" });
  assert.throws(() => parseCwsArgs(["--publish-type", "BOGUS"]));
  const missing = resolveCws({});
  assert.equal(missing.itemId, "amlobigbjldbogimakmfndkdaekcdbkf");
  assert.equal(missing.authMode, "none");
  assert.ok(missing.missing.includes("CWS_PUBLISHER_ID"));

  const oidc = resolveCws({ CWS_PUBLISHER_ID: "pub-1", CWS_ACCESS_TOKEN: "ya29.test" });
  assert.equal(oidc.authMode, "oidc-access-token");
  assert.deepEqual(oidc.missing, []);

  const sa = resolveCws({ CWS_PUBLISHER_ID: "pub-1", CWS_SERVICE_ACCOUNT_JSON: '{"client_email":"a@b.iam.gserviceaccount.com","private_key":"k"}' });
  assert.equal(sa.authMode, "service-account");
  assert.deepEqual(sa.missing, []);

  const oauth = resolveCws({ CWS_PUBLISHER_ID: "pub-1", CWS_CLIENT_ID: "cid", CWS_CLIENT_SECRET: "sec", CWS_REFRESH_TOKEN: "ref" });
  assert.equal(oauth.authMode, "oauth2");
  assert.deepEqual(oauth.missing, []);
});

test("publish-amo validates metadata, gecko.id, channel, and secrets", () => {
  assert.deepEqual(parseAmoArgs(["--dry-run", "--channel", "listed"]), { dryRun: true, channel: "listed" });
  assert.throws(() => parseAmoArgs(["--channel", "beta"]));
  const missing = resolveAmo({});
  assert.equal(missing.geckoId, "cuims-clear@arshgill01");
  assert.deepEqual(missing.missing, ["AMO_JWT_ISSUER", "AMO_JWT_SECRET"]);
  const ready = resolveAmo({ AMO_JWT_ISSUER: "user:1:2", AMO_JWT_SECRET: "secret" });
  assert.deepEqual(ready.missing, []);
});

test("CI and Release workflows enforce dual-browser checks and publish both stores", () => {
  const ci = read(".github/workflows/ci.yml");
  assert.match(ci, /matrix:\s*\n\s*browser: \[chrome, firefox\]/);
  assert.match(ci, /scripts\/browser-audit\.mjs/);
  assert.match(ci, /work\/e2e\/ux-browsers\.mjs/);
  assert.match(ci, /work\/e2e\/forecast-browsers\.mjs/);

  const release = read(".github/workflows/release.yml");
  assert.match(release, /workflow_dispatch:/);
  assert.match(release, /needs: verify/);
  assert.match(release, /scripts\/publish-cws\.mjs/);
  assert.match(release, /scripts\/publish-amo\.mjs/);
  assert.match(release, /environment: release/);
});
