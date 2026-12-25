# CI/CD & Dual-Browser Testing Pipeline

CUIMS Clear runs the same automated checks locally (for human contributors and parallel agent tracks) and in GitHub Actions before any release reaches the Chrome Web Store or Firefox Add-ons (AMO).

## Local Commands

| Command | What it runs |
| --- | --- |
| `npm test` | Fast unit & integration suite (`tests/*.test.mjs`) |
| `npm run check:sync` | Zero Chrome sync drift, manifest version parity, `service-worker.js` ↔ `background.scripts` parity, `popup.html`/manifest asset existence, `amo-metadata.json` validity |
| `npm run lint` | Pinned `web-ext@10.8.0 lint` on Firefox build + `git diff --check` |
| `npm run test:browsers` | Auto-locates Chrome & Firefox and runs all `tests/*.test.mjs` with both browsers active |
| `npm run audit:browsers` | Installs disposable copies of the real Chrome & Firefox extensions into fresh headless profiles and audits every popup tab/sub-state/theme, compact `368px` width, keyboard nav, `1080×1920` canvas exports, and mocked CUIMS/LMS portal pages |
| `npm run ux:browsers` | Runs `work/e2e/ux-browsers.mjs` and `work/e2e/forecast-browsers.mjs` in both Chrome & Firefox |
| `npm run verify` | Runs **all** of the above in sequence (pre-PR / pre-release gate) |
| `npm run package` | Syncs, verifies parity, builds `outputs/dist/cuims-clear-{chrome,firefox}-<ver>.zip` + `SHA256SUMS.txt` |
| `npm run bump -- X.Y.Z` | Updates `version` across both manifests cleanly |

### Running Targeted Audits & Parallel Worktrees

Every browser script creates its own `mkdtempSync` profile directory and binds an ephemeral `127.0.0.1:0` callback port, so parallel git worktrees never collide:

```sh
node scripts/browser-audit.mjs --browser firefox --only popup --out work/e2e/results/track-a
node scripts/browser-audit.mjs --browser chrome --only portal --out work/e2e/results/track-b
```

Audit reports (`report.json`) and screenshots land in the git-ignored `work/e2e/results/` directory and are uploaded as GitHub Actions artifacts (`browser-audit-chrome`, `browser-audit-firefox`) on every CI run.

---

## One-Click Release & Store Publishing (CD)

Workflow: [`.github/workflows/release.yml`](../.github/workflows/release.yml) (**Actions → Release & Publish → Run workflow**).

### Releasing a New Version

1. Bump both manifests:
   ```sh
   npm run bump -- 1.3.0
   ```
2. Update `version.release_notes["en-US"]` (and `version.approval_notes` if permissions or CUIMS requests changed) in `outputs/cuims-clear-firefox/amo-metadata.json`.
3. Run `npm run verify`, commit, and push/merge to `main`.
4. Open **GitHub → Actions → Release & Publish → Run workflow**:
   - Leave `targets: both`, `dry_run: false`, `cws_publish_type: DEFAULT_PUBLISH` and click **Run workflow**.
   - To rehearse without submitting to stores, tick `dry_run: true`.
   - If one store needs a retry later, select `targets: chrome` or `targets: firefox`.

The workflow refuses to publish unless the full Chrome + Firefox verification matrix passes, builds both zips + `SHA256SUMS.txt`, creates the GitHub Release `vX.Y.Z`, and submits to both stores in parallel.

---

## One-Time Secret Setup (5 minutes)

Create a GitHub Environment named **`release`** (**Repo Settings → Environments → New environment → `release`**; optionally add yourself as a required reviewer) and add these secrets inside it:

### 1. Firefox AMO (2 secrets)

1. Sign in at <https://addons.mozilla.org/developers/addon/api/key/>.
2. Generate API credentials and save:
   - `AMO_JWT_ISSUER` — JWT issuer (e.g. `user:12345678:90`)
   - `AMO_JWT_SECRET` — JWT secret

`scripts/publish-amo.mjs` uses `web-ext@10.8.0 sign --channel=listed --approval-timeout=0` with `outputs/cuims-clear-firefox/amo-metadata.json`, submitting directly into Mozilla's listed review queue without blocking the runner.

### 2. Chrome Web Store API v2 — GitHub OIDC + Service Account (recommended, 3 secrets)

Zero stored private keys and zero 7-day OAuth expiry:

1. **Publisher ID (`CWS_PUBLISHER_ID`)**: Open the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) → **Account** → copy your **Publisher ID** (UUID).
2. **Service Account (`CWS_SERVICE_ACCOUNT`)**:
   - In Google Cloud Console (project `cuims-clear-release`), enable **Chrome Web Store API**, **IAM Service Account Credentials API**, and **Security Token Service API**.
   - Under **IAM & Admin → Service Accounts**, create a service account (e.g. `cws-publisher@<project-id>.iam.gserviceaccount.com`) and save its email as `CWS_SERVICE_ACCOUNT`.
   - Link that service account email in [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) → **Account**.
3. **Workload Identity Provider (`CWS_WIF_PROVIDER`)**:
   - Under **IAM & Admin → Workload Identity Federation**, create a pool (e.g. `github-actions`) and an OIDC provider (`https://token.actions.githubusercontent.com`) restricted to `assertion.repository == "Arshgill01/cuims-clear" && assertion.environment == "release"`.
   - Grant `roles/iam.workloadIdentityUser` on the service account to that pool's principalSet for `Arshgill01/cuims-clear`.
   - Save the full provider resource name (`projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/<POOL>/providers/<PROVIDER>`) as `CWS_WIF_PROVIDER`.
4. **Extension ID (`CWS_ITEM_ID`, optional)**: Defaults to CUIMS Clear's live ID (`amlobigbjldbogimakmfndkdaekcdbkf`).

*(Fallback: `scripts/publish-cws.mjs` also accepts `CWS_SERVICE_ACCOUNT_JSON` or OAuth2 `CWS_CLIENT_ID` / `CWS_CLIENT_SECRET` / `CWS_REFRESH_TOKEN` if OIDC secrets are not set.)*

> **Note:** Store APIs handle normal version updates automatically. The only changes that still require a one-time visit to the store web consoles are adding new host/API permissions or changing privacy disclosure questionnaires.
