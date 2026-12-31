// A new semester is out under Result Type "Session" while Final still lists
// only the closed ones: parsing it, reading it, and joining the two.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fakeCuims, memoryStorage, TIMETABLE_HTML } from "./fake-cuims.mjs";
import { contentSource } from "./content-source.mjs";

const FILES = ["attendance-parse.js", "academic-calendar.js", "attendance-model.js", "attendance-view.js", "marks-model.js", "marks-view.js", "gpa-view.js", "result-view.js", "lecture-plan.js", "attendance-client.js", "attendance-daemon.js"];
const context = vm.createContext({ URL, URLSearchParams, Headers, AbortSignal, TextEncoder, Intl, Date, Math, JSON, console, setTimeout });
for (const name of FILES) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const A = context.CuimsAttendance;
const M = context.CuimsMarks;
const fixture = (name) => readFileSync(new URL(`./fixtures/cuims/${name}`, import.meta.url), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));
const FINAL = fixture("result.html");
const SHOWN = fixture("result-session.html");
// Result Type "Session" answers with its lists and no result yet.
const LISTS = SHOWN.replace(/<div id="ContentPlaceHolder1_wucResult1_dvResult"[\s\S]*<\/form>/, "</form>");
const DEC_31 = Date.UTC(2026, 11, 31, 12);
const FIELD = "ctl00$ContentPlaceHolder1$wucResult1$";
const sems = (result) => plain(result.semesters.map((sem) => [sem.sem, Boolean(sem.session)]));

function setup({ final = FINAL, lists = LISTS, shown = SHOWN, stored = {}, at = DEC_31 } = {}) {
  const posts = [];
  const served = { final, lists, shown };
  const server = fakeCuims({
    signedIn: true,
    pages: {
      "/result.aspx": (fields) => {
        if (!fields) return served.final;
        posts.push(fields);
        return fields.get(`${FIELD}btnShowResult`) ? served.shown : served.lists;
      },
    },
  });
  const clock = { time: at };
  const loads = [];
  const fetchImpl = (target, options) => {
    if (/result\.aspx/.test(target)) loads.push(clock.time);
    return server.fetchImpl(target, options);
  };
  const storage = memoryStorage({
    uid: "24BCS00000",
    password: "secret",
    resultWantedAt: at - 1000,
    attendanceTimetable: { slots: A.parseTimetable(TIMETABLE_HTML), savedAt: at, session: "25262" },
    attendanceMeta: { reportId: "RID+/=", sessionId: "25262", at },
    attendanceLeaves: { v: A.LEAVES_VERSION, apps: { dl: [], ml: [] }, pending: {}, dlAt: at, mlAt: at, checkedAt: at },
    ...stored,
  });
  const bg = A.createDaemon({ storage, fetchImpl, solveCaptcha: async () => "Ab12", now: () => clock.time, sleep: async (ms) => (clock.time += ms) });
  const again = async (minutes = 5) => {
    clock.time += minutes * 60_000;
    storage.data.resultWantedAt = clock.time - 1000;
    return bg.refresh("manual");
  };
  return { bg, storage, posts, loads, served, clock, again };
}

test("the Session table's credits and grades are read by column, not its internal and external marks", () => {
  const read = plain(M.parseResultPage(SHOWN));
  assert.equal(read.cgpa, null);
  assert.deepEqual(read.semesters, [{
    sem: 3,
    sgpa: null,
    courses: [
      { code: "24CSH-201", title: "Operating Systems", credits: 4, grade: "A" },
      { code: "24CST-202", title: "Theory of Computation", credits: 4, grade: "B+" },
      { code: "24GPT-203", title: "General Proficiency-3", credits: 1, grade: "Qualified" },
    ],
  }]);
});

test("the exam session follows the calendar, and supplementary sessions never match", () => {
  const options = A.selectOptions(SHOWN, `${FIELD}ddlSession`);
  const at = (year, month) => M.sessionToRead(null, { semesters: [] }, new Date(year, month - 1, 15).getTime());
  assert.deepEqual([at(2026, 12), at(2027, 1), at(2027, 4), at(2027, 5), at(2026, 8), at(2026, 11)], ["2026-12", "2026-12", "2026-12", "2027-05", "2026-05", "2026-05"]);
  assert.equal(M.sessionOption(options, "2026-12"), "26271");
  assert.equal(M.sessionOption(options, "2025-12"), "25261", "the long month name");
  assert.equal(M.sessionOption(options, "2025-05"), "24252", "not May-2025(I)");
  assert.equal(M.sessionOption(options, "2027-05"), "");
});

test("a read adds the new semester to Final's, with an estimated SGPA and CGPA, its pages spaced", async () => {
  const { bg, storage, posts, loads } = setup();
  await bg.refresh("manual");
  const saved = storage.data.attendanceResult;
  assert.deepEqual(sems(saved), [[1, false], [2, false], [3, true]]);
  assert.equal(saved.cgpa, 8.28);
  assert.deepEqual(plain(saved.session), { id: "2026-12", sem: 3 });
  assert.equal(posts.length, 2);
  assert.equal(posts[0].get("__EVENTTARGET"), `${FIELD}ddlResultType`);
  assert.equal(posts[0].get("__VIEWSTATE"), "vs");
  assert.deepEqual(["ddlResultType", "ddlSession", "ddlCategory", "btnShowResult"].map((name) => posts[1].get(FIELD + name)), ["Session", "26271", "REG", "Show Result"]);
  assert.equal(posts[1].get("__VIEWSTATE"), "vs-session");
  assert.ok(loads[1] - loads[0] >= 6000 && loads[2] - loads[1] >= 6000, "six seconds apart");
  assert.doesNotMatch(JSON.stringify(saved), /TEST STUDENT|24BCS00000/);

  const latest = M.latestSemester(saved);
  assert.equal(latest.sem, 3);
  assert.equal(latest.sgpa, 8.5);
  assert.equal(latest.sgpaProvisional, true);
  assert.equal(latest.cgpaBefore, 8.28);
  assert.equal(latest.cgpaProvisional, true);
  assert.ok(Math.abs(latest.cgpa - (8.28 * 18 + 68) / 26) < 0.001);
  assert.match(context.CuimsResultView.renderResult(saved, { reveal: { seenSem: 2 } }), /Semester 3 result is out/);
});

test("the session's own SGPA is kept as official while the CGPA stays an estimate", () => {
  const read = M.parseResultPage(SHOWN.replace("SGPA : <", "SGPA : 8.50 <"));
  const latest = M.latestSemester(M.joinSession(M.parseResultPage(FINAL), null, read));
  assert.equal(latest.sgpaProvisional, false);
  assert.equal(latest.cgpaProvisional, true, "Final's CGPA is from before this semester");
  assert.equal(latest.cgpaBefore, 8.28);
});

test("once Final lists the semester it wins, and the Session view is not read again", async () => {
  const { bg, storage, posts, served, again } = setup();
  await bg.refresh("manual");
  const block = FINAL.match(/<tr><td>\s*<div id="ContentPlaceHolder1_wucResult1_dlResult_div_sticky_0"[\s\S]*?<\/table><\/div>\s*<\/td><\/tr>/)[0];
  served.final = FINAL.replace(block, block.replace(/(lblSem_0"[^>]*>)2/, "$13").replace("SGPA : 8.78", "SGPA : 8.60").replaceAll("_0\"", "_9\"") + block);
  await again();
  assert.deepEqual(sems(storage.data.attendanceResult), [[1, false], [2, false], [3, false]]);
  assert.equal(storage.data.attendanceResult.semesters[2].sgpa, 8.6);
  assert.equal(posts.length, 2, "Final already has that session's semester");
});

test("a semester seen in Session outlives a Final or a Session view without it", async () => {
  const { bg, storage, served, again } = setup();
  await bg.refresh("manual");
  served.shown = LISTS;
  await again();
  assert.deepEqual(sems(storage.data.attendanceResult), [[1, false], [2, false], [3, true]]);
});

test("CUIMS failing at the Session view keeps Final and leaves the ask open", async () => {
  for (const [code, broken] of [["busy", { url: "https://students.cuchd.in/result.aspx", status: 503, text: async () => "" }], ["limit", '<div id="uims_sidebar"><ul id="menu-content"></ul></div>']]) {
    const { bg, storage, served, clock } = setup({ shown: broken });
    await bg.refresh("manual");
    assert.deepEqual(sems(storage.data.attendanceResult), [[1, false], [2, false]], code);
    assert.equal(storage.data.attendanceResult.savedAt, 0, code);
    assert.ok(code === "busy" ? storage.data.attendanceBackoffUntil > clock.time : storage.data.pagesPausedUntil > clock.time, `${code} holds the next read back`);
    served.shown = SHOWN;
    clock.time += 60 * 60_000;
    await bg.refresh("manual");
    assert.deepEqual(sems(storage.data.attendanceResult), [[1, false], [2, false], [3, true]], `${code}: read without asking again`);
  }
});

test("no Session view, or no such session, is an ordinary read of Final", async () => {
  for (const change of [{ final: FINAL.replace(/<option value="Session">Session<\/option>/, "") }, { lists: LISTS.replace(">Dec-2026<", ">June-2026<") }]) {
    const { bg, storage, clock } = setup(change);
    await bg.refresh("manual");
    assert.deepEqual(sems(storage.data.attendanceResult), [[1, false], [2, false]]);
    assert.ok(storage.data.attendanceResult.savedAt > clock.time - 60_000);
  }
});

test("a first semester shows up from Session while Final is still empty", async () => {
  const none = FINAL.replace(/<div id="ContentPlaceHolder1_wucResult1_dvResult"[\s\S]*<\/form>/, "</form>");
  const { bg, storage } = setup({ final: none, shown: SHOWN.replace(/(lblSem_0"[^>]*>)3/, "$11") });
  await bg.refresh("manual");
  assert.deepEqual(sems(storage.data.attendanceResult), [[1, true]]);
});

test("a session opened on CUIMS adds only a newer semester, and never a CGPA from one semester", async () => {
  const { bg, storage, posts } = setup({ stored: { attendanceResult: { ...plain(M.parseResultPage(FINAL)), savedAt: 5, triedAt: 5 } } });
  assert.equal(await bg.ingestResultPage(SHOWN.replace(/(lblSem_0"[^>]*>)3/, "$12"), "session"), null, "an old session changes nothing");
  assert.equal(storage.data.attendanceResult.savedAt, 5);
  await bg.ingestResultPage(SHOWN, "session");
  assert.deepEqual(sems(storage.data.attendanceResult), [[1, false], [2, false], [3, true]]);
  await bg.ingestResultPage(FINAL, "final");
  assert.deepEqual(sems(storage.data.attendanceResult), [[1, false], [2, false], [3, true]], "opening Final again keeps it");
  assert.equal(posts.length, 0);
  const fresh = setup();
  assert.equal(await fresh.bg.ingestResultPage(SHOWN, "session"), null, "Final was never read");
});

test("the open Session view is handed over by the page, without the name or UID", () => {
  for (const build of ["firefox", "chrome"]) {
    const sent = [];
    const grid = { textContent: "Semester 3", outerHTML: SHOWN.match(/<table cellspacing="0" rules="all" border="1" id="ContentPlaceHolder1_wucResult1_dlResult"[\s\S]*<\/table>/)[0] };
    const page = vm.createContext({
      document: { documentElement: null, body: null, addEventListener() {}, getElementById: () => null, querySelector: (selector) => (/_ddlResultType/.test(selector) ? { value: "Session" } : /_dlResult/.test(selector) ? grid : null), querySelectorAll: () => [] },
      location: { pathname: "/result.aspx" },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      chrome: { storage: { onChanged: { addListener() {} }, local: { set() {} } }, runtime: { sendMessage: (message) => sent.push(message) } },
      Event: class {},
      console,
    });
    vm.runInContext(contentSource(build), page);
    vm.runInContext("shareResultPage(); shareResultPage();", page);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].view, "session");
    assert.doesNotMatch(sent[0].html, /TEST STUDENT|24BCS00000/);
    assert.equal(M.parseResultPage(sent[0].html).semesters[0].sem, 3);
  }
});
