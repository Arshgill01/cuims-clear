# AGENTS.md

CUIMS Clear: a Firefox + Chrome MV3 extension for students.cuchd.in and lms.cuchd.in.
Read `PRODUCT.md` and `DESIGN.md` before UI work.

## Layout

- `outputs/cuims-clear-firefox/` is the source of truth. Edit there, then run
  `npm run sync` to copy the shared files into `outputs/cuims-clear-chrome/`.
  Chrome-only files: `manifest.json`, `service-worker.js` (its `importScripts` list
  mirrors Firefox's `background.scripts`), PNG icons, README/PRIVACY wording.
- A new shared file must be added to `scripts/sync-chrome-build.sh`, both manifests
  (content scripts and/or background), and `popup.html` if the popup uses it.
- Models are DOM-free and shared by page, popup, background and tests
  (`attendance-model.js`, `marks-model.js`, `forecast-model.js`, `lms-model.js`,
  `insights-model.js`, `deadlines-model.js`).
- Keep new popup features out of `popup.js`: a model, a `*-view.js` returning escaped
  HTML, and only the wiring in `popup.js` (see insights, deadlines, `notices.js`,
  `popup-updates.js`, `popup-themes.js`). Files loaded before `popup.js` may only declare
  or bind handlers; tests that run `popup.js` alone must load them first.
- Background-only scripts go in Firefox's `background.scripts` and Chrome's
  `service-worker.js` `importScripts` (e.g. `badge-bg.js`, `deadlines-bg.js`).

- Phone app: `phone/` is a static web app (no server, no request but its own files) built
  into `outputs/phone/` (ignored) by `scripts/build-phone.mjs`, which copies the
  extension's models in unchanged: never fork their logic. `npm run phone` serves it to
  phones on the Wi-Fi. `phone-pack.js` (in the extension, copied in; Settings → Phone shows it as a QR code via `popup-phone.js`) is the code a phone is handed and must never carry the
  UID, password, names or CUIMS tokens. iPhones get no manifest link, so a Home Screen
  icon keeps the address with the code in it (its storage is apart from Safari's).
  `tests/ios/` drives it in a real iOS simulator on GitHub's Macs (`ios.yml`).

## Verify & CI/CD

- **Mandatory pre-PR gate:** run `npm run verify` locally before opening a PR or marking
  UI/extension work ready. It runs the exact same pipeline as `.github/workflows/ci.yml`:
  1. `npm run check:sync` — zero Chrome sync drift, manifest version parity,
     `service-worker.js` `importScripts` parity with Firefox `background.scripts`,
     `popup.html` / manifest asset existence, and `amo-metadata.json` sanity.
  2. `npm run lint` — pinned `web-ext@10.8.0 lint` on `outputs/cuims-clear-firefox` +
     `git diff --check`.
  3. `npm run test:browsers` — auto-locates Chrome & Firefox (macOS/Linux, fails loudly if
     missing) and runs every `tests/*.test.mjs` including real-browser tests.
  4. `npm run audit:browsers` — installs disposable copies of the real Chrome and Firefox
     extensions into isolated headless profiles and hits every popup tab/sub-state/theme,
     canvas export (`Result Slip` + `Wrapped`), keyboard navigation, compact width, and
     intercepted CUIMS/LMS portal pages (`result.aspx`, Marks View, Timetable, LMS) for
     runtime errors, overflow, `.goal` row-wrapping, and overlapping controls.
  5. `npm run ux:browsers` — runs `work/e2e/ux-browsers.mjs` and
     `work/e2e/forecast-browsers.mjs` in both Chrome and Firefox.
- **Fast iteration loops:**
  - `npm test` — pure unit tests (~5s, no browser launch).
  - `node scripts/browser-audit.mjs --browser chrome --only popup` (or `firefox` / `portal`)
    for rapid single-browser UI checks; pass `--out <dir>` to keep separate screenshot runs.
- **Parallel agent tracks (git worktrees):**
  - Every browser test and audit creates its own disposable `mkdtempSync` profile and
    ephemeral localhost port, so multiple worktrees can run `npm run verify` concurrently
    without locking or polluting each other.
  - Never hand-edit `outputs/cuims-clear-chrome/`; edit `outputs/cuims-clear-firefox/` and
    run `npm run sync` so merges across parallel tracks stay clean.
- **One-click publishing (CD):**
  - Run `npm run bump -- X.Y.Z`, update `outputs/cuims-clear-firefox/amo-metadata.json`
    `release_notes` (and `approval_notes` if behaviour changed), verify with `npm run verify`,
    and merge to `main`.
  - Trigger `.github/workflows/release.yml` (**Actions → Release & Publish → Run workflow**);
    it re-runs the full Chrome + Firefox gate, builds deterministic zips + `SHA256SUMS.txt`,
    creates the GitHub Release, and publishes to both Chrome Web Store (API v2) and Firefox
    AMO (`web-ext sign --channel=listed`). See `docs/CI-CD.md` for one-time secret setup.
- Live checks against real CUIMS use `.env` (`CUIMS_UID`, `CUIMS_PASSWORD`) and
  disposable profiles; see `work/e2e/README.md`. Keep page loads at least six to
  eight seconds apart, never submit forms on CUIMS, and delete raw captures and
  screenshots afterwards: they hold personal data.

## CUIMS rules of thumb

- CUIMS refuses bursts of page loads (empty menu or error.html). Background page
  reads go through `attendance-daemon.js` (pacing, budgets, refusal pauses); never
  fetch CUIMS pages from anywhere else.
- Fixtures in this public repo must not contain a real student's marks, UID, name,
  photo or leave remarks: keep the markup, replace the values.
- Marks: CU weights each kind of assessment by a fixed share (theory internal 40 =
  assignment 10, surprise test 4, quiz 4, MSTs 20, attendance 2); never sum raw rows
  for a percentage. See `marks-model.js`.
- Every page parser has marker ids (`PAGE_MARKERS` in `attendance-parse.js`). A served
  page with none of them throws `page-shape`; the daemon keeps the last data and records
  it in `cuimsPageShapes`, and the popup says so. Add markers for any new page read.
- Result (`result.aspx`): CU letters A+ 10, A 9, B+ 8, B 7, C+ 6, C 5, D 4, F 0
  reproduce real SGPAs and CGPA; "Qualified" carries no grade point. CU's split is
  theory 40/60, practical 60/40; hybrid and Aptitude/Soft Skills have none.
- A new semester shows under Result Type "Session" (Dec-2026, Regular, Show Result: two
  postbacks) before Final lists it, with no SGPA or CGPA and with internal and external
  marks before the credits. `joinSession` keeps it marked `session` until Final has it.
- GPA calculator (`gpa-view.js`, maths in `marks-model.js`: `sgpaOf`, `pastOf`,
  `gpaOutlook`, `gpaSeed`): no request; what is typed is `gpaCalc` in storage.local, a
  STUDENT_KEY. Typing patches only `[data-gpa-out]` nodes (`patchGpa`) so the caret stays.
- Credits: only in each course's lecture plan PDF on `frmMyCourse.aspx` (a postback per
  course). `my-courses.js` reads them from the tab when the student presses Read, 8 s
  apart; `lecture-plan.js` parses the Reporting Services PDF with DecompressionStream (no
  library). Kept in `attendanceCourseInfo` (STUDENT_KEY), ingested by the daemon.
- Signature themes change more than colour: `signature` in `themes.js` sets
  `data-signature` (popup) / `data-cc-signature` (CUIMS, LMS). Founding 100 / Black Card:
  `founders*.css`; Last Bench: `chalk*.css`, every rule scoped (tests check), Kalam bundled
  in `fonts/` for the popup only (no web-accessible resources).
- LMS deadlines come from Moodle's `core_calendar_get_action_events_by_timesort`
  (session key from any LMS page). Never sign into the LMS from the background.
- Medical Leave (`medical-leave.js`) fills From/To only; Proceed and Save stay with the
  student.
- Duty Leave: Type and Next Step are async UpdatePanel postbacks; a date is a full
  page postback (fixed ids `txtDate`/`txtFromDate`). `duty-leave.js` never presses Save.
