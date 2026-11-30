# Next batch: for review before anything ships

> **Status (30 Nov 2026):** rebased onto 1.1.0 + README and shipped as 1.2.0 on branch
> `release/1.2.0`, with a GPA calculator and the Last Bench theme on top. See
> `store/RELEASE-NOTES-1.2.0.md`.

Branch `feat/next-batch` (worktree `../cuims-clear-next`), on top of `origin/main`
(1.1.0, PR #7) and `ci/github-actions`. One commit per item, so each can be picked or
dropped on its own. Nothing is pushed, versions are still 1.1.0, no store package built.

## Commits

| Commit | What | Depends on |
| --- | --- | --- |
| `0410628` ci | GitHub Actions: unit tests, real-browser tests (Chrome + Firefox), sync drift, manifest version parity, web-ext lint (pinned 10.8.0), PR whitespace. Also on branch `ci/github-actions` alone, for main. | none |
| `afd3700` hardening | A CUIMS page with none of its parser's marker ids is a `page-shape` failure: last data kept, retried on cadence, popup banner names the page, Copy details / Copy diagnostics carry its id skeleton (no values). | none |
| `63746f1` attendance | "Since you last looked" (new classes, leave decided, marks posted) and "Worth checking" (absent on approved leave, marked twice, absent on holiday/break), Copy list. Cached data only. | none |
| `469ce30` attendance | Toolbar badge counting subjects under goal (switch in Settings), "Don't skip" on today's remaining classes with no room. | none |
| `41163c4` leave | File medical leave card on CUIMS's Medical Leave page: recent whole days absent, not already on leave, effect of approval; fills From/To only. | none |
| `566bd11` marks | Grades card from Result page (CGPA, SGPA bars, SGPA needed this semester); end-term targets per current subject. | none |
| `2b7587f` lms | Due tab: LMS deadlines from Moodle's Timeline service, grouped by day, .ics export. | none |
| `2f3b0ba` marks | "How it adds up" names each subject's scheme; Aptitude/Soft Skills no longer typed as theory. | `566bd11` |
| `8e66686` firefox | `gecko_android` in the Firefox manifest; popup fills the phone tab. | none |
| `3baef5c` refactor | Update notices and theme picker out of `popup.js` (1,521 → ~1,270 lines). | touches popup.js |
| last | Privacy policy section for all of the above, AGENTS.md, e2e README, this file. | all |

Later commits edit the same files (popup.js, popup.html, popup.css, manifests, the sync
list), so cherry-picking a subset out of order will need small conflict fixes; dropping
from the end is clean.

## Evidence

- `CHROME_BIN=… FIREFOX_BIN=… npm test`: 431/431, none skipped (was 383 + 8 skipped).
- `web-ext lint` (10.8.0, Firefox build, with `gecko_android`): 0 errors, the same 10
  warnings as 1.1.0 (two moved into the split files).
- `work/e2e/ux-browsers.mjs` in Chrome and Firefox: no errors.
- Screenshots (seeded storage, no portal requests): `node work/e2e/next-popup-shots.mjs
  attendance marks due settings`, `UA=android WIDTH=390 HEIGHT=844 FIXED=1 …`, and the
  Medical Leave card from `tests/medical-leave.test.mjs` in `work/e2e/results/`.
- Fixtures for Medical Leave, Result and LMS deadlines were hand-built from one
  read-only live capture (1 Nov 2026, `work/e2e/capture-next.mjs`) with every value
  invented; the raw capture was deleted.

## Not verified / judgment calls

- No live end-to-end run of the new background reads (Result, LMS service) against the
  real portal from the extension itself; the request shapes match the live capture.
- Medical Leave: what Proceed opens could not be captured without submitting; the card
  stops at filling From/To. CUIMS's minimum-days rule is not known locally.
- Firefox for Android: lint and a phone-sized popup only; not run on a device.
- The CI browser job has not run on GitHub yet (Ubuntu's AppArmor step is the usual snag).
- The CAPTCHA item from the earlier discussion needed no work: main already reads all
  530 labelled corpus captchas exactly.
- Grade points (A+ 10 … D 4) match a real transcript for every grade seen (A+, A, B+, B,
  C+); C, D, F are from CU's published scale. End-term figures are totals, not grades.
