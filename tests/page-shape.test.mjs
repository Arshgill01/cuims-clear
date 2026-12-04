import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fakeCuims, memoryStorage, TIMETABLE_HTML, dutyLeavePage, medicalLeavePage, dateSheetPage } from "./fake-cuims.mjs";

const FILES = ["attendance-parse.js", "academic-calendar.js", "attendance-model.js", "marks-model.js", "attendance-client.js", "attendance-daemon.js", "notices.js"];
const context = vm.createContext({ URL, URLSearchParams, Headers, AbortSignal, TextEncoder, Intl, Date, Math, JSON, console, setTimeout });
for (const name of FILES) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const A = context.CuimsAttendance;
const N = context.CuimsNotices;
const fixture = (name) => readFileSync(new URL(`./fixtures/cuims/${name}`, import.meta.url), "utf8");

// Monday 28 Sep 2026, 11:00 IST.
const MONDAY_11 = Date.UTC(2026, 8, 28, 5, 30);
const MENU = '<div id="uims_sidebar"><ul class="nav" id="menu-content"><li><a href="StudentHome.aspx">Home</a></li></ul></div>';
// What a redesign looks like: the page is served, with its menu, but none
// of the ids the parser knows. A real student's values sit in it.
const REDESIGNED = `<html><head><title>My Time Table</title></head><body>${MENU}<input type="hidden" id="hfUID" value="24BCS99999" /><table id="ContentPlaceHolder1_ttNew"><tr><td>Mon</td><td>Secret Name</td></tr></table><table id="ContentPlaceHolder1_ttNew_ctl02_row"></table></body></html>`;

function daemon(server, storage) {
  let time = MONDAY_11;
  const instance = A.createDaemon({ storage, fetchImpl: server.fetchImpl, solveCaptcha: async () => "Ab12", now: () => time, sleep: async (ms) => (time += ms) });
  return { ...instance, advance: (ms) => (time += ms) };
}

test("every page the background reads is recognised in the shape CUIMS serves it today, data or not", () => {
  assert.equal(A.pageKnown("timetable", TIMETABLE_HTML), true);
  assert.equal(A.pageKnown("timetable", '<table id="grdMain"></table>'), true, "October 2026's markup");
  assert.equal(A.pageKnown("dl", dutyLeavePage([])), true);
  assert.equal(A.pageKnown("dl", '<input id="ContentPlaceHolder1_rblType_1" type="radio" />'), true, "Internal tab, history one postback away");
  assert.equal(A.pageKnown("ml", medicalLeavePage([])), true);
  assert.equal(A.pageKnown("ml", '<input id="txtFromDate" />'), true, "no history yet, only the form");
  assert.equal(A.pageKnown("datesheet", dateSheetPage([])), true);
  assert.equal(A.pageKnown("marks", fixture("marks-current.html")), true);
  assert.equal(A.pageKnown("result", '<span id="ContentPlaceHolder1_wucResult1_lblCGPA">8.1</span>'), true);
  for (const kind of ["timetable", "dl", "ml", "datesheet", "marks", "result"]) assert.equal(A.pageKnown(kind, REDESIGNED), false, kind);
});

test("a page's fingerprint is its skeleton: control ids, no row copies, no values or text", () => {
  const print = A.pageFingerprint("timetable", REDESIGNED, "https://students.cuchd.in/frmMyTimeTable.aspx?x=secret");
  assert.equal(print.path, "/frmMyTimeTable.aspx", "no query: it can carry ids");
  assert.equal(print.title, "My Time Table");
  assert.equal(print.tables, 2);
  assert.deepEqual([...print.ids], ["ContentPlaceHolder1_ttNew", "menu-content"]);
  const text = JSON.stringify(print);
  assert.doesNotMatch(text, /24BCS99999|Secret Name|hfUID/);
});

test("a redesigned timetable is said, not read as no classes: attendance stays fresh and the old timetable is kept", async () => {
  const slots = A.parseTimetable(TIMETABLE_HTML);
  // Leave read today and report ids saved: the week-old timetable is the one page due.
  const storage = memoryStorage({
    uid: "24BCS00000",
    password: "secret",
    attendanceTimetable: { slots, savedAt: MONDAY_11 - 8 * 24 * 3600_000, session: "25262" },
    attendanceMeta: { reportId: "RID+/=", sessionId: "25262", at: MONDAY_11 },
    attendanceLeaves: { v: A.LEAVES_VERSION, apps: { dl: [], ml: [] }, pending: {}, dlAt: MONDAY_11, mlAt: MONDAY_11, checkedAt: MONDAY_11 },
  });
  const server = fakeCuims({ signedIn: true, pages: { "/frmmytimetable.aspx": REDESIGNED } });
  const bg = daemon(server, storage);
  const result = await bg.refresh("manual");
  assert.equal(result.error || "", "");
  assert.equal(result.snapshot.subjects.length, 3, "the attendance read stands");
  assert.equal(storage.data.attendanceTimetable.slots.length, slots.length, "the last timetable stays");
  assert.ok(storage.data.attendanceTimetable.failedAt > 0, "retried on the hourly cadence");
  const shape = storage.data.cuimsPageShapes.timetable;
  assert.ok(shape.badAt > 0 && !shape.okAt);
  assert.equal(shape.fingerprint.path, "/frmMyTimeTable.aspx");
  assert.ok(storage.data.cuimsJournal.some((entry) => entry.result === "page-shape"));

  // CUIMS serves it as before: recognised again, and the note goes.
  server.state.pages = {};
  bg.advance(2 * 3600_000);
  await bg.refresh("manual");
  const again = storage.data.cuimsPageShapes.timetable;
  assert.ok(again.okAt > again.badAt);
  assert.equal(N.shapeNotice(storage.data.cuimsPageShapes), null);
});

test("a redesigned leave page keeps the last applications instead of reading as no leave", async () => {
  const leaves = { v: A.LEAVES_VERSION, apps: { dl: [{ id: "1", kind: "dl", dlType: "vdl", days: ["2026-09-25"], timings: [], state: "pending" }], ml: [] }, pending: {}, dlAt: MONDAY_11 - 2 * 86400_000, mlAt: MONDAY_11, checkedAt: MONDAY_11 - 2 * 86400_000 };
  const storage = memoryStorage({ uid: "24BCS00000", password: "secret", attendanceLeaves: leaves, attendanceTimetable: { slots: A.parseTimetable(TIMETABLE_HTML), savedAt: MONDAY_11, session: "25262" }, attendanceMeta: { reportId: "RID+/=", sessionId: "25262", at: MONDAY_11 } });
  const server = fakeCuims({ signedIn: true, pages: { "/frmstudentapplydutyleave.aspx": REDESIGNED } });
  const bg = daemon(server, storage);
  await bg.refresh("manual");
  assert.equal(server.state.requests.filter((line) => /dutyleave/i.test(line)).length, 1);
  assert.equal(storage.data.attendanceLeaves.apps.dl.length, 1, "the pending application is still there");
  assert.ok(storage.data.attendanceLeaves.dlTriedAt > 0);
  assert.ok(storage.data.cuimsPageShapes.dl.badAt > 0);
});

test("Marks View in a shape the parser does not know is a page-shape, not an empty session", async () => {
  const storage = memoryStorage({ uid: "24BCS00000", password: "secret", marksWantedAt: MONDAY_11 - 1000, attendanceTimetable: { slots: A.parseTimetable(TIMETABLE_HTML), savedAt: MONDAY_11, session: "25262" }, attendanceMeta: { reportId: "RID+/=", sessionId: "25262", at: MONDAY_11 }, attendanceLeaves: { v: A.LEAVES_VERSION, apps: { dl: [], ml: [] }, pending: {}, dlAt: MONDAY_11, mlAt: MONDAY_11, checkedAt: MONDAY_11 } });
  const server = fakeCuims({ signedIn: true, marksView: REDESIGNED });
  const bg = daemon(server, storage);
  await bg.refresh("manual");
  assert.equal(server.state.marksLoads, 1);
  assert.ok(storage.data.cuimsPageShapes.marks.badAt > 0);
  assert.ok(storage.data.attendanceExamMarks.triedAt > 0);
  assert.equal(storage.data.attendanceExamMarks.sessions, undefined, "nothing invented");
});

test("the popup names what CUIMS changed and what that leaves out of date", () => {
  assert.equal(N.shapeNotice({}), null);
  assert.equal(N.shapeNotice({ timetable: { okAt: 20, badAt: 10 } }), null, "recognised since");
  const one = N.shapeNotice({ timetable: { badAt: 10 } });
  assert.match(one.text, /^CUIMS changed its My Time Table page, so CUIMS Clear can't read it until an update\. Today's classes and the Forecast use the last timetable read\.$/);
  const two = N.shapeNotice({ dl: { okAt: 1, badAt: 30 }, marks: { badAt: 20 } });
  assert.deepEqual([...two.kinds], ["dl", "marks"]);
  assert.match(two.text, /Duty Leave and Marks View pages, so CUIMS Clear can't read them/);
});
