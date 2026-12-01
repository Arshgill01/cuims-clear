// Each course weighed by its own lecture plan (CUIMS's My Courses page)
// instead of CU's fixed shares, when the plan is known, adds up to 100 and
// has a weight for every row Marks View posts. The schemes below are the
// real ones for the courses in the Marks View fixtures (a course's scheme is
// the same for every student on it); the marks are the fixtures' invented
// ones.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { lecturePlanPdf } from "./lecture-plan-pdf.mjs";

const context = vm.createContext({ URL, URLSearchParams, Intl, Date, Math, JSON, console, DecompressionStream, Blob, Response, Uint8Array });
for (const name of ["attendance-parse.js", "academic-calendar.js", "attendance-model.js", "attendance-view.js", "marks-model.js", "marks-view.js", "gpa-view.js", "lecture-plan.js"]) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const M = context.CuimsMarks;
const A = context.CuimsAttendance;
const P = context.CuimsLecturePlan;
const plain = (value) => JSON.parse(JSON.stringify(value));
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 0.01, `${label}: ${actual} vs ${expected}`);

const exams = (list) => list.map(([name, max, weighted]) => ({ name, max, weighted }));
const repeat = (count, make) => Array.from({ length: count }, (_, index) => make(index + 1));
const THEORY = [["External Theory", 60, 60], ["Assignment/PBL", 10, 10], ["Attendance Marks", 2, 2], ["Mid-Semester Test-1", 20, 10], ["Quiz", 4, 4], ["Surprise Test", 12, 4], ["Mid-Semester Test-2", 20, 10]];
const SCHEMES = {
  "24CST-302": THEORY,
  "24CSH-301": [["Practical Evaluations", 40, 20], ["End Term Hybrid Theory", 60, 30], ["Attendance Marks", 2, 2], ["Surprise Test", 12, 4], ["Practical MST", 10, 4], ...repeat(10, (n) => [`Practical\nWorksheet/Projects ${n}`, 30, 2]), ["Quiz", 4, 4], ["Assignment/PBL", 10, 6], ["MST-1 Hybrid", 20, 5], ["MST-2 Hybrid", 20, 5]],
  "24CSH-316": [...repeat(3, (n) => [`Assignment/PBL-${n}`, 20, 6]), ["Attendance Marks", 2, 2], ["Surprise Test Score", 12, 5], ...repeat(3, (n) => [`Practical Test-${n}`, 30, 7.5]), ["Mid Term", 15, 7.5], ["Mini Project-Implementation\nand Demonstration", 40, 20], ["Mini Project Design, Report\nand Presentation", 50, 25]],
  "24CSP-305": [["External Viva / Voce", 40, 40], ...repeat(10, (n) => [`Experiment-${n}`, 30, 4.5]), ["Mid-Term Test", 15, 15]],
  "24TDP-311": [["External Viva / Voce", 40, 40], ["Write X (Soft Skills)", 10, 10], ["Presentation (Soft Skills)", 10, 10], ["Attendance and\nEngagement Score (LMS)", 4, 4], ...repeat(3, (n) => [`Quiz-${n}(Unit-${n})`, 6, 2]), ...repeat(3, (n) => [`Live Assignment-${n}(Unit-${n})`, 30, 10])],
  "24TDT-312": [["External Theory", 60, 60], ["Assignment/PBL", 12, 6], ["Attendance Marks", 4, 4], ["Mid-Semester Test-1", 20, 10], ["Surprise Test", 12, 4], ["Mid-Semester Test-2", 20, 10], ["Quiz", 6, 6]],
};
const planOf = (code) => ({ credit: 3, exams: exams(SCHEMES[code].map(([name, max, weighted]) => [name.replace("\n", " "), max, weighted])), reader: 2 });
const key = (code) => code.replace(/[^A-Z0-9]/gi, "").toUpperCase();
const plans = Object.fromEntries(Object.keys(SCHEMES).map((code) => [key(code), { code, plan: planOf(code) }]));
const current = M.parseMarksPage(readFileSync(new URL("./fixtures/cuims/marks-current.html", import.meta.url), "utf8")).subjects;
const subject = (code) => current.find((entry) => entry.code === code);

test("the plan reader joins a name wrapped onto a second line, and follows a table onto the next page", async () => {
  for (const [code, split, repeatHeader] of [["24CSH-301", null, false], ["24CSH-301", 9, false], ["24CSH-316", 6, true], ["24TDP-311", 3, false], ["24CSP-305", 7, true]]) {
    const plan = await P.readPlan(lecturePlanPdf({ code, exams: SCHEMES[code], splitAt: split, repeatHeader }));
    assert.deepEqual(plain(plan.exams), plain(planOf(code).exams), `${code} split ${split}`);
  }
  // A number inside a name is not its marks.
  const wrapped = await P.readPlan(lecturePlanPdf({ exams: [["External Theory", 60, 60], ["Practical\nWorksheet/Projects 7", 30, 40]] }));
  assert.deepEqual(plain(wrapped.exams.at(-1)), { name: "Practical Worksheet/Projects 7", max: 30, weighted: 40 });
});

test("a plan adds up to 100 or is not used; its end term is what Marks View never posts", () => {
  const hybrid = M.planScheme(planOf("24CSH-301"));
  assert.equal(hybrid.internalMax, 50);
  assert.equal(hybrid.externalMax, 50);
  assert.deepEqual(hybrid.external.map((exam) => exam.name), ["Practical Evaluations", "End Term Hybrid Theory"]);
  assert.equal(M.planScheme(planOf("24CSP-305")).externalMax, 40, "a Mid-Term Test is internal");
  assert.equal(M.planScheme(planOf("24CST-302")).internalMax, 40);
  // Cut short at a page (8 experiments and the viva: 76).
  assert.equal(M.planScheme({ exams: exams([["External Viva / Voce", 40, 40], ...repeat(8, (n) => [`Experiment-${n}`, 30, 4.5])]) }), null);
  assert.equal(M.planScheme(null), null);
  assert.equal(M.planScheme({ exams: [] }), null);
});

test("a hybrid course counts each row at its plan's weight, not CU's shares", () => {
  const cu = M.scoreSubject(subject("24CSH-301"));
  const own = M.scoreSubject(subject("24CSH-301"), { plans });
  assert.equal(cu.scheme, "cu");
  assert.equal(own.scheme, "plan");
  // Practical MST 7/10 at 4, worksheets at 2 each, the hybrid MSTs at 5 each.
  near(own.outOf, 4 + 2 + 2 + 2 + 5 + 5, "out of");
  near(own.points, 0.7 * 4 + (19.5 / 30) * 2 + (26.5 / 30) * 2 + (27 / 30) * 2 + 0.75 * 5 + 0.85 * 5, "points");
  near(own.percent, 78.33, "percent");
  assert.deepEqual(plain(own.kinds.map((kind) => [kind.key, kind.weight])), [["lab-test", 4], ["experiment", 6], ["mst", 10]]);
  assert.ok(own.kinds.every((kind) => !kind.guessed));
  const end = M.endTermNeeds(own);
  assert.equal(end.scheme, "plan");
  assert.equal(end.internalMax, 50);
  assert.equal(end.external, 50);
  near(end.internal, 39.17, "internal");
  assert.equal(M.endTermNeeds(cu), null, "CU's shares give a hybrid no split");
  assert.match(M.schemeNote(own), /^From this course's lecture plan: internal 50 \(Attendance 2 · Surprise tests 4 · Lab tests 4 · Experiments 20 · Quizzes 4 · Assignments 6 · MSTs 10\), out of the assessments held so far\. The end term is the other 50\.$/);
});

test("every course with a plan reads its own way; the rest keep CU's shares and say how to get theirs", () => {
  const summary = M.summarize(current, { plans });
  const by = Object.fromEntries(summary.subjects.map((entry) => [entry.code, entry]));
  near(by["24CSH-316"].percent, ((18 / 20 + 15 / 20 + 17 / 20) * 6 + (7.25 / 12) * 5 + 0 + 7.5) / 38 * 100, "316");
  assert.equal(M.endTermNeeds(by["24CSH-316"]), null, "no named end term in 316's plan");
  near(by["24CST-302"].percent, 67.5, "theory: same as CU's shares");
  near(by["24CSP-305"].percent, (32.25 / 37.5) * 100, "305");
  assert.equal(M.endTermNeeds(by["24CSP-305"]).external, 40);
  near(by["24TDP-311"].percent, (36.6667 / 44) * 100, "311");
  assert.equal(M.endTermNeeds(by["24TDT-312"]).external, 60, "aptitude gets its plan's split");
  assert.equal(by["24SMT-341"].scheme, "cu");
  assert.match(M.schemeNote(by["24SMT-341"]), /Read the lecture plans on CUIMS's My Courses page for this course's own weights\.$/);
  // 304's plan was cut short: known, but not used.
  const cut = M.scoreSubject(subject("24CSP-304"), { plan: { exams: exams([["External Viva / Voce", 40, 40], ...repeat(8, (n) => [`Experiment-${n}`, 30, 4.5])]) } });
  assert.equal(cut.scheme, "cu");
  assert.match(M.schemeNote(cut), /Its lecture plan doesn't give a weight for every assessment here, so these shares instead\.$/);
});

test("a row named unlike any in the plan takes the one weight its kind and maximum have there, or the course keeps CU's shares", () => {
  const base = subject("24CSP-305");
  const renamed = { ...base, items: base.items.map((item) => (item.name === "Experiment-6" ? { ...item, name: "Lab Experiment 12" } : item)) };
  const own = M.scoreSubject(renamed, { plans });
  assert.equal(own.scheme, "plan");
  near(own.outOf, 37.5, "out of");
  const stray = { ...base, items: [...base.items, { name: "Viva Extra", max: 10, got: 8, absent: false }] };
  assert.equal(M.scoreSubject(stray, { plans }).scheme, "cu");
});

test("the Marks tab says which weights it used", () => {
  const saved = { current: "26271", sessions: { 26271: { label: "CurrentSession-26271", savedAt: 1, subjects: current } } };
  assert.match(A.renderMarks(saved, {}), /weighted like CU</);
  const mixed = A.renderMarks(saved, { plans });
  assert.match(mixed, /6 weighted by their lecture plans, the rest like CU/);
  assert.match(mixed, /From this course&#39;s lecture plan|From this course's lecture plan/);
  assert.match(mixed, /End term, out of 50:/);
});
