# CUIMS Clear 1.2.0: release notes

Packages (built from `release/1.2.0`):
- Chrome Web Store: `outputs/dist/cuims-clear-chrome-1.2.0.zip`
- Firefox Add-ons: `outputs/dist/cuims-clear-firefox-1.2.0.zip`
- Checksums: `outputs/dist/SHA256SUMS-1.2.0.txt`

No new permissions or hosts since 1.0.0. Firefox's manifest now also declares Firefox for
Android (`gecko_android`, same minimum as desktop).

## Short version

- **GPA calculator** (Marks tab → GPA calculator). This semester's subjects, credits and the
  grade you expect give the SGPA, the CGPA after it, and the SGPA a target CGPA needs. Your
  CGPA and each semester's SGPA come from CUIMS's Result page, read once when asked; without
  it, earlier semesters can be typed as SGPA and credits. Nothing is requested while typing.
- **Credits from CUIMS.** On CUIMS's My Courses and Lecture Plan page, a card reads each
  course's lecture plan (the page's own Download PDF, one every eight seconds, read on the
  device by `lecture-plan.js`) and the calculator fills in every course's credits. The row
  under each course shows its credits and L-T-P split.
- **Marks by each course's own scheme.** The same lecture plan lists every assessment with its
  maximum and weighted marks. Once read, each row of Marks View counts at its own weight (the
  hybrid course's MSTs at 5 each, worksheets at 2, and so on) instead of CU's fixed shares, and
  the end-term figure uses the plan's split, so hybrids and Aptitude get one too. A plan that
  doesn't add up to 100, or misses a posted row, is not used and the course keeps CU's shares.
- **Due tab**: every LMS assignment and quiz deadline from the LMS's own calendar service,
  grouped Overdue / Today / Tomorrow / This week / Later, with Add to calendar.
- **Last Bench**, a chalkboard theme for exam season and the first signature theme open to
  everyone: slate board, chalk lettering in Kalam (bundled), wooden frame, hatched meters.
- **Attendance**: Since you last looked; absences worth checking (absent on an approved leave
  day or a holiday, marked twice); a toolbar badge for subjects under your goal; Don't skip on
  today's classes.
- **Marks**: what each end-term needs for a total of 40/60/75/90; each subject says how its
  figure is made; Aptitude and Soft Skills no longer get a theory split.
- **Medical Leave** on CUIMS: a card that lists recent days absent and fills From and To.
- **Redesign detection**: a CUIMS page that no longer matches what the extension knows is
  reported as changed (last data kept) instead of showing as empty.
- CI: unit tests, real-browser tests, sync drift, version parity and web-ext lint on every PR.

## Chrome Web Store

Paste the Description (with its "What changed in 1.2" paragraph), the host permission
justification and the Reviewer instructions from `store/chrome/listing.md`.

## Firefox Add-ons

Release notes: `release_notes` in `outputs/cuims-clear-firefox/amo-metadata.json`.
Notes to reviewer: `approval_notes` in the same file (the "Since 1.2" sentences at its end).

## In the extension (What's new card, update-check.js)

1. A GPA calculator on the Marks tab: pick the grade you expect in each subject for your SGPA, the CGPA it leaves, and the SGPA a target CGPA needs. Your CGPA comes from CUIMS's Result, and each course's credits from its lecture plan on My Courses.
2. Marks weighted by each course's own scheme: read the lecture plans on CUIMS's My Courses page and every assessment counts at the weight its plan gives it.
3. A Due tab with every LMS assignment and quiz deadline, grouped by day, and Add to calendar.
4. Last Bench, a chalkboard theme for exam season, for everyone: on the Theme tab.
5. Since you last looked, absences worth checking with your teacher, a toolbar badge for subjects under your goal, what each end-term needs, and a Medical Leave helper on CUIMS.

## Checked against the live portal (30 Nov 2026)

One session with the developer's own account, in a disposable Chrome profile
(`work/e2e/live-1.2.0.mjs`): sign-in through the extension; the popup's paced reads of
attendance, Marks View and Result (three refreshes about 75 s apart, no refusal); the Result
gave four semesters and the stated CGPA, and every semester's SGPA worked out from its grades
matched the SGPA CUIMS prints ("Qualified" left out); the GPA calculator filled this semester's
ten subjects and the CGPA from CUIMS. The LMS opened through CUIMS's SSO, the open LMS page
handed its session key over, and the Due tab listed the four deadlines the LMS's own Timeline
service returned. My Time Table's course table lists only code and title; credits are in each
course's lecture plan on My Courses.

Later the same night, the My Courses card on the real page: nine lecture plans read in 73 s
with no refusal, each course's credits and L-T-P shown under it, and the GPA calculator
filled with nine of ten courses' credits (the summer-training course has no plan).

A second sign-in 90 s after that session met CUIMS's page limit (empty menu); the extension
reported it as a page limit, not a sign-out. Firefox for Android has only been linted and
rendered at phone size.

On 1 Dec, a Firefox test of the card failed every plan: in a Firefox content script the
buffer a Response builds belongs to the page, and slicing it was refused. Fixed by copying the
bytes first (`tests/courses.test.mjs` runs the card in Firefox now); then live in Firefox, with
the session carried over from a Chrome sign-in: nine plans in 74 s, no refusal. Each plan's
assessment table, read live, matched Marks View's row names one to one; long names wrap onto a
second line, and one table ran onto the next page under the page header and footer. With both
handled, all nine plans add up to 100.
