// 1.2.0 on the real portal, once, with .env's login in a disposable Chrome
// profile. Read-only: no CUIMS form is submitted. What it checks:
//  1. sign-in through the extension, then the popup's own paced reads:
//     attendance, Marks View and Result (the GPA calculator's semesters);
//  2. the LMS through CUIMS's SSO, then the Due tab's deadlines;
//  3. last, one load of My Time Table, to see what its course table lists
//     (looking for credits).
// The extension's daemon paces its own pages; this script adds one page of
// its own, at least 20 s after the last. A refusal stops the CUIMS part.
// Raw pages and screenshots hold personal data: OUT must be outside the repo.
//   OUT=/somewhere ENV_FILE=../cuims-clear/.env node work/e2e/live-1.2.0.mjs
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launchBrowser } from "./browser-launch.mjs";

process.loadEnvFile(path.resolve(process.env.ENV_FILE || ".env"));
assert.ok(process.env.CUIMS_UID && process.env.CUIMS_PASSWORD, "CUIMS_UID and CUIMS_PASSWORD in .env");
const out = process.env.OUT;
assert.ok(out && !path.resolve(out).startsWith(process.cwd()), "OUT=<dir outside the repo>");
mkdirSync(out, { recursive: true });
chmodSync(out, 0o700);
const pkg = path.resolve("outputs/cuims-clear-chrome");
const temp = mkdtempSync(path.join(tmpdir(), "cc-live-120-"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stamp = () => new Date().toISOString().slice(11, 19);
const log = (...args) => console.log(stamp(), ...args);
const save = (name, body) => writeFileSync(path.join(out, name), body, { mode: 0o600 });
const report = { steps: [] };
const step = (name, data) => {
  report.steps.push({ at: stamp(), name, ...data });
  log(name, JSON.stringify(data));
};

const browser = await launchBrowser("chrome", { profileDir: path.join(temp, "profile") });
try {
  const id = await browser.installExtension(pkg);
  const popup = await browser.newPage();
  await popup.setViewport({ width: 440, height: 600, deviceScaleFactor: 2 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  const store = (keys) => popup.evaluate((keys) => chrome.storage.local.get(keys), keys);
  const set = (values) => popup.evaluate((values) => chrome.storage.local.set(values), values);
  const ask = (message) => popup.evaluate((message) => new Promise((resolve) => chrome.runtime.sendMessage(message, resolve)), message);
  await set({ uid: process.env.CUIMS_UID, password: process.env.CUIMS_PASSWORD, rateNudge: { done: true }, popupView: "settings" });

  // 1. Sign in the way Open CUIMS does.
  await ask({ type: "cuims-clear:open-cuims", tabId: 0 });
  const target = await browser.waitForTarget((t) => /students\.cuchd\.in/.test(t.url()), { timeout: 30_000 });
  const tab = await target.page();
  await tab.waitForFunction(() => /studenthome\.aspx/i.test(location.pathname), { timeout: 150_000, polling: 1000 });
  step("signed in", {});
  let lastTabPage = Date.now();

  // The popup's own reads: attendance, then Marks View and Result when asked.
  const paused = async () => {
    const s = await store({ pagesPausedUntil: 0, tabLimitedAt: 0, attendanceStatus: null });
    return Number(s.pagesPausedUntil || 0) > Date.now() || /limit|refus|busy/i.test(String(s.attendanceStatus?.code || ""));
  };
  await set({ marksWantedAt: Date.now(), resultWantedAt: Date.now() });
  for (let round = 1; round <= 5; round += 1) {
    const answer = await ask({ type: "cuims-clear:attendance-refresh" });
    const s = await store({ attendanceSnapshot: null, attendanceExamMarks: null, attendanceResult: null, attendanceStatus: null, cuimsPageShapes: null, pagesPausedUntil: 0 });
    const result = s.attendanceResult;
    step(`refresh ${round}`, {
      answer: answer && { ok: answer.ok, code: answer.code || "", error: String(answer.error || "").slice(0, 80) },
      subjects: s.attendanceSnapshot?.subjects?.length || 0,
      marksSessions: Object.keys(s.attendanceExamMarks?.sessions || {}).length,
      result: result ? { semesters: result.semesters?.length || 0, cgpa: result.cgpa != null, triedAt: Boolean(result.triedAt), savedAt: Boolean(result.savedAt) } : null,
      shapes: Object.fromEntries(Object.entries(s.cuimsPageShapes || {}).map(([key, value]) => [key, { ok: Boolean(value.okAt), bad: Boolean(value.badAt && value.badAt > (value.okAt || 0)) }])),
      paused: Number(s.pagesPausedUntil || 0) > Date.now(),
    });
    if (await paused()) {
      step("stopped: CUIMS refused or paused pages", {});
      break;
    }
    if (result?.savedAt && s.attendanceExamMarks?.savedAt) break;
    await wait(75_000);
  }

  // The GPA half with what was read, and the figures checked by hand.
  const { attendanceResult: result } = await store({ attendanceResult: null });
  if (result?.semesters?.length) {
    const points = { "A+": 10, O: 10, A: 9, "B+": 8, B: 7, "C+": 6, C: 5, D: 4, P: 4, F: 0 };
    const sems = result.semesters.map((semester) => {
      const graded = semester.courses.filter((course) => course.grade.toUpperCase() in points);
      const credits = graded.reduce((sum, course) => sum + course.credits, 0);
      const sgpa = credits ? graded.reduce((sum, course) => sum + course.credits * points[course.grade.toUpperCase()], 0) / credits : null;
      return { sem: semester.sem, courses: semester.courses.length, graded: graded.length, statedSgpa: semester.sgpa, computedSgpa: sgpa == null ? null : Math.round(sgpa * 100) / 100, grades: [...new Set(semester.courses.map((course) => course.grade))] };
    });
    step("result parsed", { cgpaStated: result.cgpa != null, semesters: sems.map(({ sem, courses, graded, statedSgpa, computedSgpa, grades }) => ({ sem, courses, graded, sgpaMatches: statedSgpa == null || computedSgpa == null ? null : Math.abs(statedSgpa - computedSgpa) < 0.006, grades })) });
    save("result-store.json", JSON.stringify(result, null, 1));
  }
  await set({ popupView: "marks", marksPart: "gpa" });
  await popup.reload();
  await wait(2_500);
  await popup.screenshot({ path: path.join(out, "popup-gpa.png") });
  step("gpa pane", await popup.evaluate(() => ({
    sgpaHero: document.querySelector(".gpa-hero .fc-big")?.textContent,
    rows: document.querySelectorAll(".gpa-rows .gpa-title").length,
    pastCard: document.querySelector('[aria-label="Grades"] .section-label, [aria-label="Semesters before this one"] .section-label')?.textContent,
    errors: window.__errors || [],
  })));

  // 2. The LMS through CUIMS's own SSO, then Due.
  await wait(Math.max(0, lastTabPage + 20_000 - Date.now()));
  await ask({ type: "cuims-clear:launch-lms", tabId: 0 });
  const lmsTarget = await browser.waitForTarget((t) => /lms\.cuchd\.in/.test(t.url()), { timeout: 60_000 }).catch(() => null);
  if (lmsTarget) {
    const lms = await lmsTarget.page();
    await lms.waitForFunction(() => /lms\.cuchd\.in/.test(location.host) && !/login/.test(location.pathname) && document.readyState === "complete", { timeout: 120_000, polling: 1000 }).catch(() => {});
    step("lms", { at: new URL(lms.url()).pathname });
    // An open LMS page hands its session key over (deadlines-tab.js).
    let deadlines = null;
    for (let i = 0; i < 30 && !(deadlines?.state && !deadlines.working); i += 1) {
      await wait(1_000);
      ({ lmsDeadlines: deadlines } = await store({ lmsDeadlines: null }));
    }
    step("due from the open LMS page", { state: deadlines?.state, error: deadlines?.error || "", events: deadlines?.events?.length ?? null });
    await set({ popupView: "due" });
    await popup.reload();
    await wait(2_500);
    await popup.screenshot({ path: path.join(out, "popup-due.png") });
    step("due tab", await popup.evaluate(() => ({ text: (document.querySelector("#view-due")?.innerText || "").split("\n").filter(Boolean).slice(0, 3).map((line) => line.slice(0, 40)) })));
  } else step("lms", { opened: false });

  // 3. My Time Table's course table, last: which columns it has.
  await wait(Math.max(0, lastTabPage + 25_000 - Date.now()));
  if (!(await paused())) {
    const response = await tab.goto("https://students.cuchd.in/frmMyTimeTable.aspx", { waitUntil: "load", timeout: 60_000 });
    lastTabPage = Date.now();
    const html = await response.text();
    save("timetable.html", html);
    await wait(3_000);
    const course = await tab.evaluate(() => {
      const table = document.querySelector("#ContentPlaceHolder1_grdCourseDetail, #ContentPlaceHolder1_gvMyTimeTableDetails");
      if (!table) return { found: false, tables: [...document.querySelectorAll("table[id]")].map((t) => t.id) };
      const rows = [...table.rows].map((row) => [...row.cells].map((cell) => cell.textContent.replace(/\s+/g, " ").trim()));
      return { found: true, id: table.id, header: rows[0], sample: rows.slice(1, 3).map((row) => row.map((cell, index) => (index === 1 ? "<title>" : cell))) };
    });
    step("timetable course table", course);
    save("timetable-dom.html", await tab.content());
  } else step("timetable skipped: pages paused", {});
} catch (error) {
  step("stopped", { error: String(error.message).slice(0, 200) });
} finally {
  save("report.json", JSON.stringify(report, null, 1));
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
