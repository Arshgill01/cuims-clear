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

1. A GPA calculator on the Marks tab: give each subject its credits and the grade you expect for your SGPA, the CGPA it leaves, and the SGPA a target CGPA needs. Your CGPA and every semester's SGPA come from CUIMS's Result.
2. A Due tab with every LMS assignment and quiz deadline, grouped by day, and Add to calendar.
3. Last Bench, a chalkboard theme for exam season, for everyone: on the Theme tab.
4. Since you last looked, absences worth checking with your teacher, a toolbar badge for subjects under your goal, what each end-term needs, and a Medical Leave helper on CUIMS.

## Not verified against the live portal

The Result read and the LMS calendar service were matched to one read-only capture on
1 Nov 2026 and to fixtures; neither has run from the extension against the real portal.
Check both in your own browser before uploading: open the Marks tab → GPA calculator →
Read from CUIMS, and open the Due tab while signed into the LMS. Firefox for Android has
only been linted and rendered at phone size.
