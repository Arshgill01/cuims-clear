# Real-browser harness

Drives Chrome and Firefox with the packaged extension. `node_modules` is not
committed: run `npm install` here first.

## Portable UX checks

From the repository root, run `npm ci` first. Set `CHROME_BIN` / `FIREFOX_BIN`
when the browser is not at a standard Linux/macOS path.

```
node work/e2e/ux-browsers.mjs firefox outputs/cuims-clear-firefox
node work/e2e/ux-browsers.mjs chrome outputs/cuims-clear-chrome
node work/e2e/ux-browsers.mjs firefox /path/to/unpacked-store-package --baseline
```

The harness installs a disposable instrumented copy of the actual extension.
It intercepts every portal request, tests search/pagination/focus, dialog safety,
theme switching and removed-panel cleanup, and records JSON/screenshot evidence
in ignored `work/e2e/results`. Test instrumentation never enters the build.
`--baseline` records regressions without enforcing the new performance assertions.
`FIREFOX_TEST_SANDBOX=off` is available for constrained test containers only.
If a test environment uses a trusted proxy CA, `FIREFOX_CA_FILE` imports that
certificate into the disposable profile using `certutil` (`libnss3-tools`);
certificate verification remains enabled.

For one ordinary live page/login flow (no bursts or deliberate failures):

```
node work/e2e/live-observe.mjs firefox outputs/cuims-clear-firefox
# Fill the git-ignored .env using .env.example first:
node work/e2e/live-observe.mjs firefox outputs/cuims-clear-firefox --with-login
```

The live observer logs path/status/timing and selected rate headers only. It does
not log query strings, request bodies, cookies, page contents or credentials.
Account mode seeds a disposable extension/profile; both are deleted afterward.
An ordinary successful session is a lower bound on accepted traffic, never proof
of a numeric rate limit. Browser document/resources and extension background API
requests are different categories; this page observer does not capture worker
traffic. The extension's 40/10-minute budget and 30-second manual gap are local
policy, not measured CUIMS limits.

Offline (mocked CUIMS, no account needed):

- From the repository root, `node work/e2e/conservative-smoke.mjs`: real packaged
  Chrome worker and popup; validates the 30-second UI pause, cached attendance,
  HTTP 429/Retry-After, zero background LMS requests during cooldown (the LMS
  tab intent is recorded without loading the portal),
  and duty-leave fetching/approval updates without opening a portal tab.
  Writes ignored artifacts under `work/e2e/results/conservative/`.

- `node e2e-captcha.mjs <chrome|firefox> <package dir> [labels.json] [count]`:
  real CUIMS captchas from `../corpus` on a mocked login page, through the real
  extension. `THEME=<id>` runs it with a theme restyling the page.
- `node e2e-bg.mjs chrome <package dir>`: service worker, its captcha path
  (`CuimsCaptcha.readBytes`), popup.
- `node solver-browsers.mjs [chrome|firefox]`: the shipped solver over every
  labelled captcha in each browser's own decoder and canvas, through both the
  background path (`readBytes`) and the login page path (`readImage`).
- `node probe-themes.mjs <chrome package dir>`: toolbar icon per theme, live theme switching.
- `node cuims-login-themes.mjs <chrome package dir> <out.png>`: the public CUIMS login page in several themes.

Marks View and Duty Leave, live with the `.env` login in a disposable profile
(read-only: nothing is saved on CUIMS; pages at least eight seconds apart):

- `OUT=/tmp/dir [ONLY=marks|dl|dlform] node work/e2e/capture-marks-leave.mjs`: saves
  the server HTML of Marks View (current and previous session) and Duty Leave
  (Internal, External, each Type, a date's lecture list, Next Step) for building
  fixtures. Raw pages hold personal data: keep `OUT` outside the repository, and
  replace every obtained mark and identity before committing a fixture.
- `DL_DATE=YYYY-MM-DD DL_START=570 node work/e2e/live-marks-leave.mjs`: the packaged
  Chrome build on real CUIMS. Checks the Marks View summary and its hand-over to the
  popup, then the Duty Leave card going to External and filling CUIMS's lecture form
  for `DL_DATE` (one of the last three days) up to Next Step. Save is never pressed.
  Screenshots land in the ignored `results/live-marks-leave/`; delete them after.

Medical Leave, Result, Date Sheet and LMS deadlines, live with the `.env` login
(read-only, pages nine seconds apart, a refusal stops the CUIMS part):

- `OUT=/tmp/dir [ONLY=lms] ENV_FILE=../cuims-clear/.env node work/e2e/capture-next.mjs`:
  saves the menu (link text and paths only), those pages and the LMS calendar service's
  answer for building fixtures. Raw pages hold personal data (name, UID, photo, reasons):
  keep `OUT` outside the repository and delete it once fixtures are hand-built.

- `OUT=/tmp/dir node work/e2e/capture-result-session.mjs`: Result as it opens and its
  Session view (Result Type, the newest session, Show Result), for the same purpose and
  with the same care.

1.2.0 end to end, live with the `.env` login (one session; its pages and the extension's
own paced reads count towards CUIMS's limit, so run it at most once a sitting):

- `OUT=/outside/repo ENV_FILE=../cuims-clear/.env node work/e2e/live-1.2.0.mjs`: sign-in,
  attendance + Marks View + Result through the popup's reads (SGPAs checked against the
  grades), the GPA pane, the LMS by SSO and the Due tab, then My Time Table's course table.
  OUT holds personal data (grades, screenshots): delete it afterwards.

Popup screenshots with seeded storage (no portal request: both hosts map to localhost):

- `node work/e2e/next-popup-shots.mjs attendance marks due settings` writes
  `results/next/<tab>.png`. `SHAPES=1` shows the CUIMS-changed-a-page notice,
  `SEED='{"key":value}'` adds storage, `OPEN=<selector>` opens `<details>`,
  `THEME=<id>`, `FIXED=1` keeps the 600px frame, `UA=android WIDTH=390 HEIGHT=844`
  draws Firefox for Android's whole-tab popup. It also prints the toolbar badge.

Live (a separate debug Chrome on port 9333 with its own profile; you save your
login in that window's popup once): `load.mjs` loads the Chrome package,
`record.mjs <log>` records every cuchd.in request and the extension's state,
`act.mjs`/`watch-open.mjs` click the popup, `cuims-pages.mjs` screenshots CUIMS
pages per theme. Delete the debug profile afterwards: it holds the saved login.
