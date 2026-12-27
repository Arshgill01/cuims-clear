import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { dutyLeavePage } from "./fake-cuims.mjs";

const FILES = ["attendance-parse.js", "academic-calendar.js", "attendance-model.js", "attendance-view.js", "attendance-client.js", "attendance-daemon.js", "insights-model.js", "insights-view.js"];
const context = vm.createContext({ Intl, Date, Math, JSON, URL, URLSearchParams, Headers, AbortSignal, TextEncoder, setTimeout, console });
for (const name of FILES) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const A = context.CuimsAttendance;
const I = context.CuimsInsights;
const plain = (value) => JSON.parse(JSON.stringify(value));

const subjects = (rows) => ({ subjects: rows.map(([code, title, attended, delivered]) => ({ code, title, attended, delivered })) });
const titles = { "24CST302": "Computer Networks", "24CSP305": "Competitive Coding-II" };
const dl = (id, days, state, timings = []) => ({ id, kind: "dl", dlType: "vdl", days, timings, state });
const ml = (from, to, days, state) => ({ id: `ml|${from}|${to}`, kind: "ml", days, timings: [], state });
const marksRead = (items) => ({ current: "26271", sessions: { 26271: { label: "CurrentSession-26271", savedAt: 1, subjects: [{ title: "Computer Networks", code: "24CST-302", items }] } } });

test("since you last looked: new classes and how they went, leave decided, marks posted", () => {
  const base = I.capture({
    snapshot: subjects([["24CST-302", "Computer Networks", 30, 36], ["24CSP-305", "Competitive Coding-II", 20, 24]]),
    leaves: { apps: { dl: [dl("881", ["2026-10-14"], "pending")], ml: [] } },
    marks: marksRead([{ name: "MST-1", max: 20, got: 14 }]),
    owner: "24bcs00000",
  }, 1000);
  const now = I.capture({
    snapshot: subjects([["24CST-302", "Computer Networks", 32, 39], ["24CSP-305", "Competitive Coding-II", 20, 23]]),
    leaves: { apps: { dl: [dl("881", ["2026-10-14"], "approved"), dl("882", ["2026-10-20"], "pending")], ml: [ml("2026-10-01", "2026-10-03", ["2026-10-01"], "rejected")] } },
    marks: marksRead([{ name: "MST-1", max: 20, got: 15 }, { name: "MST-2", max: 20, got: 18 }]),
    owner: "24BCS00000",
  }, 2000);
  const items = plain(I.changes(base, now, { titles }));
  assert.deepEqual(items.map((item) => item.type), ["leave", "leave", "marks", "marks", "classes", "classes"]);
  assert.deepEqual(items.slice(0, 2).map((item) => [item.id, item.state, item.kind]), [["881", "approved", "dl"], ["ml|2026-10-01|2026-10-03", "rejected", "ml"]], "a pending application stays out");
  assert.deepEqual(items.slice(2, 4).map((item) => [item.name, item.got, item.updated]), [["MST-1", 15, true], ["MST-2", 18, false]]);
  const networks = items.find((item) => item.type === "classes" && item.code === "24CST302");
  assert.deepEqual([networks.added, networks.present, networks.absent, networks.excused], [3, 2, 1, 0]);
  assert.equal(networks.title, "Computer Networks");
  const coding = items.find((item) => item.type === "classes" && item.code === "24CSP305");
  assert.deepEqual([coding.added, coding.excused], [0, 1], "an approved leave takes a class off the count");
  assert.equal(I.classLine(networks), "3 classes, 2 present, 1 absent · 83.3% → 82.1%");
  assert.equal(I.classLine(coding), "1 excused · 83.3% → 87.0%");
});

test("nothing to say on a first look, for another student, or across a semester", () => {
  const now = I.capture({ snapshot: subjects([["24CST-302", "Computer Networks", 30, 36]]), owner: "A" });
  assert.equal(I.changes(null, now).length, 0);
  assert.equal(I.changes(I.capture({ snapshot: subjects([["24CST-302", "x", 1, 2]]), owner: "B" }), now).length, 0);
  assert.equal(I.changes(I.capture({ snapshot: subjects([["23CST-111", "x", 1, 2]]), owner: "A" }), now).length, 0);
  assert.equal(I.sameView(I.capture({ snapshot: subjects([["X", "x", 1, 2]]) }, 1), I.capture({ snapshot: subjects([["X", "x", 1, 2]]) }, 99)), true, "the clock alone is no change");
});

test("the changes card says it plainly, escaped, and Got it is one button", () => {
  const leaves = { apps: { dl: [dl("881", ["2026-10-14", "2026-10-15"], "approved")], ml: [] } };
  const html = I.renderChanges(
    [
      { type: "result", sem: 3 },
      { type: "leave", id: "881", state: "approved", kind: "dl" },
      { type: "marks", code: "X", title: "<i>Nets</i>", name: "MST-2", got: 18, max: 20, updated: false },
      { type: "classes", code: "X", title: "Nets", added: 2, present: 2, absent: 0, excused: 0, before: 80, after: 81.5 },
    ],
    { since: Date.UTC(2026, 9, 27, 5), leaves, now: new Date(Date.UTC(2026, 9, 29, 5)) },
  );
  assert.match(html, /Semester 3 result posted<\/strong> <button[^>]*data-goto="marks"/);
  assert.match(html, /Duty leave for 14 Oct–15 Oct<\/strong> approved/);
  assert.match(html, /&lt;i&gt;Nets&lt;\/i&gt;<\/strong> MST-2 posted, 18\/20/);
  assert.match(html, /2 classes, all present · 80\.0% → 81\.5%/);
  assert.match(html, /2 days ago/);
  assert.equal(html.match(/data-insights-done/g).length, 1);
  assert.equal(I.renderChanges([], {}), "");
});

test("since you last looked: announces a newly posted semester result even across a semester subject rollover", () => {
  const r2 = { cgpa: 8.28, semesters: [{ sem: 2, sgpa: 8.78, courses: [{ code: "24CSH-103", credits: 4, grade: "B+" }] }] };
  const r3 = { cgpa: 8.55, semesters: [...r2.semesters, { sem: 3, sgpa: 9.0, courses: [{ code: "24CST-302", credits: 4, grade: "A" }] }] };
  const base = I.capture({ snapshot: subjects([["24CST-302", "Computer Networks", 30, 36]]), result: r2, owner: "24BCS00000" }, 1000);
  // Even-2027 subjects have rolled over so no attendance subject overlaps.
  const next = I.capture({ snapshot: subjects([["24CST-401", "Compilers", 0, 0]]), result: r3, owner: "24BCS00000" }, 2000);
  const items = plain(I.changes(base, next, { titles }));
  assert.deepEqual(items, [{ type: "result", sem: 3 }]);
  assert.equal(I.changes(I.capture({ snapshot: subjects([["24CST-302", "x", 1, 2]]), result: r2, owner: "OTHER" }), next).length, 0);
});

test("worth checking: an absence on an approved leave's day and time, once the record was read after that leave", () => {
  const leaves = {
    apps: { dl: [dl("881", ["2026-10-14"], "approved", ["09:30 - 10:20 AM"]), dl("882", ["2026-10-15"], "pending")], ml: [ml("2026-10-05", "2026-10-06", ["2026-10-05", "2026-10-06"], "approved")] },
    dlAt: 5000,
    mlAt: 5000,
  };
  const history = {
    "24CST302": { at: 6000, marks: [["2026-10-14", 570, "a"], ["2026-10-14", 630, "a"], ["2026-10-15", 570, "a"], ["2026-10-05", 570, "a"], ["2026-10-05", 630, "d"]] },
  };
  const list = plain(I.suspects({ history, leaves, titles }));
  assert.deepEqual(list.map((item) => [item.day, item.start, item.reason]), [["2026-10-14", 570, "dl-approved"], ["2026-10-05", 570, "ml-approved"]], "the 10:30 class is not on the leave, the 15th is still pending, and a leave mark is fine");

  const before = plain(I.suspects({ history: { "24CST302": { ...history["24CST302"], at: 4000 } }, leaves, titles }));
  assert.equal(before.length, 0, "a record read before the leave page may just predate the approval");
});

test("worth checking: a class marked twice, and an absence on a holiday or a break", () => {
  const history = {
    "24CSP305": { at: 1, marks: [["2026-09-28", 580, "p"], ["2026-09-28", 580, "a"], ["2026-10-20", 580, "a"], ["2026-10-20", 640, "p"], ["2026-11-10", 580, "a"], ["2026-10-14", 580, "a"]] },
  };
  const list = plain(I.suspects({ history, titles }));
  assert.deepEqual(list.map((item) => [item.day, item.reason, item.label || ""]), [
    ["2026-11-10", "day-off", "Diwali break"],
    ["2026-10-20", "day-off", "Dussehra"],
    ["2026-09-28", "twice", ""],
  ], "a present mark on a holiday is left alone, and an IST week is not a day off for this");
});

test("the checks card lists each mark with its reason, and the copied list reads as the student's own", () => {
  const list = [{ code: "24CST302", title: "Computer Networks", day: "2026-10-14", start: 570, kind: "a", reason: "dl-approved" }];
  const html = I.renderSuspects(list);
  assert.match(html, /Worth checking/);
  assert.match(html, /1 mark/);
  assert.match(html, /Wed, 14 Oct · 9:30/);
  assert.match(html, /Absent, but your duty leave for this day is approved/);
  assert.equal(I.suspectText(list, { codes: { "24CST302": "24CST-302" } }), "Wed, 14 Oct 2026, 9:30 AM, Computer Networks (24CST-302): Absent, but my duty leave for this day is approved");
  assert.equal(I.renderSuspects([]), "");
});

test("ungraded semester shell does NOT fire resultSemOf until a real grade appears", () => {
  const r2 = { cgpa: 8.28, semesters: [{ sem: 2, sgpa: 8.78, courses: [{ code: "24CSH-103", credits: 4, grade: "B+" }] }] };
  const r3Shell = {
    cgpa: 8.28,
    semesters: [
      ...r2.semesters,
      {
        sem: 3,
        sgpa: 0,
        courses: [
          { code: "24CST-302", credits: 4, grade: "" },
          { code: "24CSP-305", credits: 2, grade: "RL" },
          { code: "24SMT-341", credits: 3, grade: "-" },
        ],
      },
    ],
  };
  const base = I.capture({ snapshot: subjects([["24CST-302", "Computer Networks", 30, 36]]), result: r2, owner: "24BCS00000" }, 1000);
  const withShell = I.capture({ snapshot: subjects([["24CST-302", "Computer Networks", 30, 36]]), result: r3Shell, owner: "24BCS00000" }, 2000);
  assert.equal(withShell.resultSem, 2, "shell with only blank/RL/- grades keeps resultSem at 2");
  assert.deepEqual(plain(I.changes(base, withShell, { titles })), []);

  // Once a real grade posts in Sem 3, resultSem advances to 3 and announces it.
  const r3Graded = structuredClone(r3Shell);
  r3Graded.semesters[1].courses[0].grade = "A";
  const withGrade = I.capture({ snapshot: subjects([["24CST-302", "Computer Networks", 30, 36]]), result: r3Graded, owner: "24BCS00000" }, 3000);
  assert.equal(withGrade.resultSem, 3);
  assert.deepEqual(plain(I.changes(base, withGrade, { titles })), [{ type: "result", sem: 3 }]);
});

test("approved-leave decidedAt survives daily dlAt/mlAt refresh so suspects stay flagged", async () => {
  const leaves = {
    apps: {
      dl: [{ ...dl("881", ["2026-10-14"], "approved", ["09:30 - 10:20 AM"]), decidedAt: 5000 }],
      ml: [{ ...ml("2026-10-05", "2026-10-06", ["2026-10-05", "2026-10-06"], "approved"), decidedAt: 5000 }],
    },
    // Daily leave refresh bumped dlAt/mlAt far past the history read timestamp (6000).
    dlAt: 90_000,
    mlAt: 90_000,
  };
  const history = {
    "24CST302": { at: 6000, marks: [["2026-10-14", 570, "a"], ["2026-10-05", 570, "a"]] },
  };
  const list = plain(I.suspects({ history, leaves, titles }));
  assert.deepEqual(
    list.map((item) => [item.day, item.reason]),
    [["2026-10-14", "dl-approved"], ["2026-10-05", "ml-approved"]],
    "decidedAt (5000) <= history.at (6000) keeps suspects active even after daily dlAt/mlAt refresh",
  );

  // Daemon mergeLeaves preserves original decidedAt when the leave page is re-ingested later.
  const data = {};
  const storage = {
    async get(defaults) { return { ...(typeof defaults === "object" ? defaults : {}), ...data }; },
    async set(values) { Object.assign(data, values); },
    async remove(keys) { for (const k of [].concat(keys)) delete data[k]; },
  };
  let clock = 5000;
  const bg = A.createDaemon({ storage, fetchImpl: async () => { throw new Error("offline"); }, solveCaptcha: async () => "", now: () => clock, sleep: async () => {} });
  const dlHtml = dutyLeavePage([{ id: "881", timing: "09:30 - 10:20 AM", type: "Lecture Bases", dated: "14 Oct 2026", status: "Approved" }]);
  await bg.ingestLeavePage("dl", dlHtml);
  assert.equal(data.attendanceLeaves.apps.dl[0].decidedAt, 5000);
  clock = 90_000;
  await bg.ingestLeavePage("dl", dlHtml);
  assert.equal(data.attendanceLeaves.dlAt, 90_000);
  assert.equal(data.attendanceLeaves.apps.dl[0].decidedAt, 5000, "decidedAt survives daily refresh");
});
