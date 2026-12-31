// The phone app's parts without a screen: the code a phone is handed, the QR
// writer, and one day's classes. The sample student is invented.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { deflateRawSync } from "node:zlib";

const EXT = "../outputs/cuims-clear-firefox/";
for (const file of ["themes", "academic-calendar", "attendance-model", "attendance-view", "forecast-model", "deadlines-model", "marks-model", "phone-pack", "phone-qr"]) await import(`${EXT}${file}.js`);
for (const file of ["demo", "day-model", "view"]) await import(`../phone/${file}.js`);
const P = globalThis.CuimsPhone;
const A = globalThis.CuimsAttendance;
const at = (day, clock) => new Date(`${day}T${clock}:00+05:30`);
const codeOf = (rows) => deflateRawSync(JSON.stringify(rows)).toString("base64url");

test("a code carries the student's figures and comes back the same", async () => {
  const data = P.demo();
  const back = await P.decode(await P.encode(data));
  const now = new Date(P.DEMO_START);
  assert.deepEqual(A.buildAnalytics(back.snapshot, now), A.buildAnalytics(data.snapshot, now));
  assert.deepEqual(back.snapshot.slots, data.snapshot.slots);
  assert.deepEqual(back.snapshot.exams, data.snapshot.exams);
  assert.deepEqual(back.deadlines, data.deadlines);
  assert.deepEqual(back.gpa, data.gpa);
});

test("a code never carries who the student is or anything that opens CUIMS", async () => {
  const data = P.demo();
  const secret = "SECRET-VALUE";
  Object.assign(data, { uid: secret, password: secret });
  Object.assign(data.snapshot, { reportId: secret, uid: secret });
  data.snapshot.subjects[0].encryptCode = secret;
  data.snapshot.slots[0].teacher = secret;
  data.deadlines[0].url = secret;
  assert.doesNotMatch(JSON.stringify(await P.decode(await P.encode(data))), /SECRET/);
});

test("a slot for a course with no attendance row keeps its own name", async () => {
  const data = P.demo();
  data.snapshot.slots.push({ weekday: "sat", start: 600, end: 640, shortCode: "24XXX-999", title: "Extra Class", kind: "L", room: "A1-1" });
  const slot = (await P.decode(await P.encode(data))).snapshot.slots.at(-1);
  assert.deepEqual([slot.shortCode, slot.title, slot.room], ["24XXX-999", "Extra Class", "A1-1"]);
});

test("a full QR link is one an ordinary phone camera can take", async () => {
  const link = `https://example.github.io/cuims-clear/#c=${await P.encode(P.demo())}`;
  assert.ok(link.length < 1000, `${link.length} characters`);
  assert.ok((P.qr(link).length - 17) / 4 <= 22);
  assert.throws(() => P.qr("x".repeat(2954)), /too-long/);
});

test("damaged, foreign and hostile codes are refused or cleaned", async () => {
  const good = await P.encode(P.demo());
  for (const bad of ["", "hello", "https://example.com/", good.slice(0, 200), "A".repeat(400), "A".repeat(20_000), codeOf({ a: 1, padding: "0123456789" }), codeOf([99, 0, "", "", "", "", []])]) {
    await assert.rejects(P.decode(bad), /bad-code/, bad.slice(0, 30));
  }
  const evil = "<img src=x onerror=alert(1)>";
  const data = await P.decode(codeOf([1, 1.5, evil, evil, evil, evil, [[evil, evil, 9e9, -4, "x", [evil], [[evil, 1, evil]]]], [[99, -1, 9999, 0, evil, evil], null, [0, 600, 40, [evil, evil], "L", evil]], [[evil, 0, "2027-02-08", evil], [1]], [[evil, evil, evil, 1800000000]], [evil]]));
  assert.equal(data.goal, "standard");
  assert.equal(data.gpa, null);
  const now = at("2027-01-18", "09:00");
  const html = [P.views.today(P.buildDay(data, now)), P.views.attendance(data, now), P.views.ahead(data, now), P.views.you(data, { checks: [["a", evil]], note: evil, theme: "clear" })].join("");
  assert.doesNotMatch(html, /<img/);
});

test("now, next, and back-to-back periods as one class", () => {
  const data = P.demo();
  const day = P.buildDay(data, new Date(P.DEMO_START));
  assert.equal(day.live.title, "Operating Systems");
  assert.equal(day.live.room, "B2-304");
  assert.equal(day.next.title, "Machine Learning");
  assert.deepEqual(day.blocks.map((block) => block.keys.length), [1, 1, 1, 1, 1, 2]);
  assert.deepEqual(day.blocks.slice(0, 2).map((block) => [block.state, block.mark, block.open.length]), [["past", "present", 0], ["past", "present", 0]]);
});

test("skipping a two-period lab counts both classes, as the Forecast planner does", () => {
  const data = P.demo();
  const now = new Date(P.DEMO_START);
  const lab = P.buildDay(data, now).blocks.at(-1);
  const day = P.buildDay(data, now, { plan: lab.open });
  assert.equal(day.blocks.at(-1).skipping, true);
  assert.equal(day.impact.skipped, 2);
  const planner = A.buildForecast(data.snapshot, null, now, { goal: "standard", calendar: "cu", plan: lab.open, day: day.key }).plan;
  assert.deepEqual(day.impact, planner.impact);
  assert.equal(day.planned, 2);
});

test("a skip that has passed leaves the plan", () => {
  const data = P.demo();
  const lecture = P.buildDay(data, at("2027-01-20", "10:30")).blocks[2];
  assert.equal(P.buildDay(data, at("2027-01-20", "10:30"), { plan: lecture.open }).planned, 1);
  assert.equal(P.buildDay(data, at("2027-01-20", "11:45"), { plan: lecture.open }).planned, 0);
});

test("after the last class it opens on the next day with classes", () => {
  const data = P.demo();
  const evening = P.buildDay(data, at("2027-01-22", "21:00"));
  assert.equal(evening.key, "2027-01-25");
  assert.equal(evening.isToday, false);
  const back = P.buildDay(data, at("2027-01-22", "21:00"), { day: "2027-01-22" });
  assert.match(P.views.today(back), /Done for today/);
});

test("a holiday and the break say so, with the day classes start", () => {
  const data = P.demo();
  const holiday = P.buildDay(data, at("2027-01-25", "09:00"), { day: "2027-01-26" });
  assert.deepEqual(holiday.blocks, []);
  assert.match(P.views.today(holiday), /Republic Day/);
  const winter = P.views.today(P.buildDay(data, at("2026-12-25", "09:00")));
  assert.match(winter, /Classes start Monday, 4 January|Classes start Monday 4 January/);
});

test("a new semester with no attendance yet still opens", () => {
  const data = P.demo();
  data.snapshot.subjects = [];
  data.snapshot.exams = [];
  data.deadlines = [];
  const now = at("2027-01-18", "09:00");
  assert.match(P.views.today(P.buildDay(data, now)), /B2-304/);
  assert.match(P.views.attendance(data, now), /No subjects yet/);
  assert.match(P.views.ahead(data, now), /Nothing coming up/);
});

test("the popup sends what is saved, without what is past, and nothing before a first read", () => {
  const context = vm.createContext({ CuimsAttendance: A, CuimsMarks: globalThis.CuimsMarks, document: { querySelector: () => null }, chrome: { storage: { onChanged: { addListener() {} } } } });
  vm.runInContext(readFileSync(new URL(`${EXT}popup-phone.js`, import.meta.url), "utf8"), context);
  const { snapshot, deadlines } = P.demo();
  const stored = { attendanceSnapshot: snapshot, attendanceGoal: "strict", academicCalendar: "auto", theme: "clear", lmsDeadlines: { events: deadlines } };
  const data = context.phoneData(stored, { uid: "24BCA10000", today: "2027-02-10", now: deadlines[1].due });
  assert.deepEqual(data.snapshot.exams.map((exam) => exam.day), ["2027-02-10", "2027-02-11", "2027-02-12"]);
  assert.deepEqual(data.deadlines.map((item) => item.name), ["Mini project proposal"]);
  assert.deepEqual([data.goal, data.calendar, data.gpa], ["strict", "uic", null]);
  const result = { cgpa: 8, semesters: [{ sem: 1, sgpa: 8, courses: [{ code: "24SMT-101", title: "Calculus", credits: 4, grade: "B+" }] }] };
  const { cgpa, sgpa, sem } = context.phoneData(stored, { result }).gpa;
  assert.deepEqual([cgpa, sgpa, sem], [8, 8, 1]);
  assert.equal(context.phoneData({ attendanceSnapshot: null }), null);
});
