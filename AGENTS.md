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

## Verify

- `npm test`: every `tests/*.test.mjs` (node:test, vm-loaded sources).
- Real-browser tests run only with browsers set:
  `CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" FIREFOX_BIN=/Applications/Firefox.app/Contents/MacOS/firefox npm test`
- Browser tests serve fixtures at real CUIMS URLs through request interception;
  screenshots go to the ignored `work/e2e/results/`.
- CI (`.github/workflows/ci.yml`) runs on every PR and push to main: unit tests,
  real-browser tests (Chrome + Firefox on Ubuntu), a sync-drift check (fails if
  `npm run sync` changes the Chrome build), manifest version parity, and
  `web-ext lint` (pinned) on the Firefox build. Run the same locally before a PR.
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
