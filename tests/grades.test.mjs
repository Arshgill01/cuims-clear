import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fakeCuims, memoryStorage, TIMETABLE_HTML } from "./fake-cuims.mjs";
import { contentSource } from "./content-source.mjs";

const FILES = ["attendance-parse.js", "academic-calendar.js", "attendance-model.js", "attendance-view.js", "marks-model.js", "marks-view.js", "gpa-view.js", "result-view.js", "attendance-client.js", "attendance-daemon.js"];
const context = vm.createContext({ URL, URLSearchParams, Headers, AbortSignal, TextEncoder, Intl, Date, Math, JSON, console, setTimeout });
for (const name of FILES) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const A = context.CuimsAttendance;
const M = context.CuimsMarks;
const R = context.CuimsResultView;
const fixture = (name) => readFileSync(new URL(`./fixtures/cuims/${name}`, import.meta.url), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));
const near = (actual, expected, label = "") => assert.ok(Math.abs(actual - expected) < 0.005, `${label} ${actual} ≠ ${expected}`);
const item = (name, max, got) => ({ name, max, got, absent: false });
const MONDAY_11 = Date.UTC(2026, 8, 28, 5, 30);

test("Result: every semester's SGPA, credits and grades, and the CGPA, in semester order", () => {
  const result = plain(M.parseResultPage(fixture("result.html")));
  assert.equal(result.cgpa, 8.28);
  assert.deepEqual(result.semesters.map((semester) => [semester.sem, semester.sgpa, semester.courses.length]), [[1, 7.78, 3], [2, 8.78, 4]]);
  assert.deepEqual(result.semesters[1].courses[3], { code: "24GPT-121", title: "General Proficiency-1", credits: 1, grade: "Qualified" });
  assert.equal(M.gradedCredits(result.semesters[1].courses), 9, "a Qualified course carries no grade point");
  assert.equal(JSON.stringify(result).includes("TEST STUDENT"), false, "no name in what is kept");
});

test("CU's ten-point letters reproduce each SGPA and the CGPA", () => {
  const result = M.parseResultPage(fixture("result.html"));
  const plan = M.cgpaPlan(result);
  near(plan.computed, 149 / 18, "CGPA from the grades");
  assert.equal(plan.cgpa, 8.28, "CUIMS's own figure is the one planned from");
  assert.equal(plan.credits, 18);
  assert.equal(plan.now, 9);
  assert.equal(plan.basis, "semester 2");
  for (const semester of result.semesters) {
    const points = semester.courses.reduce((sum, course) => sum + (M.gradePoints(course.grade) ?? 0) * (M.gradePoints(course.grade) == null ? 0 : course.credits), 0);
    near(Math.round((points / M.gradedCredits(semester.courses)) * 100) / 100, semester.sgpa, `semester ${semester.sem}`);
  }
});

test("the SGPA this semester needs for each CGPA, and when 10 cannot reach it", () => {
  const result = M.parseResultPage(fixture("result.html"));
  const plan = plain(M.cgpaPlan(result, { credits: 9, targets: [8.28, 8.6, 9] }));
  near(plan.targets[0].sgpa, 8.28, "keep");
  near(plan.targets[1].sgpa, (8.6 * 27 - 8.28 * 18) / 9, "reach 8.6");
  assert.equal(plan.targets[1].reach, true);
  assert.equal(plan.targets[2].reach, false, "9 needs an SGPA of 10.44");
  assert.equal(M.cgpaPlan({ semesters: [] }), null);
  const auto = plain(M.cgpaPlan(result));
  assert.deepEqual(auto.targets.map((entry) => entry.target), [8.28, 8.38, 8.53, 8.78]);
});

test("course type follows its assessments, and the end-term need follows CU's 40/60 and 60/40 splits", () => {
  const theory = { title: "OS", code: "24CST-205", items: [item("Assignment", 10, 9), item("Attendance Marks", 2, 2), item("MST-1", 20, 15), item("Quiz", 4, 4), item("Surprise Test", 12, 11), item("MST-2", 20, 19)] };
  assert.equal(M.courseType(theory), "theory");
  const needs = plain(M.endTermNeeds(theory));
  near(needs.internal, (M.scoreSubject(theory).percent / 100) * 40);
  assert.equal(needs.external, 60);
  assert.deepEqual(needs.targets.map((entry) => [entry.total, entry.need, entry.reach]), [[40, 5, true], [60, 25, true], [75, 40, true], [90, 55, true]]);

  const lab = { title: "Lab", items: [item("Experiment-1", 30, 24), item("Experiment-2", 30, 27), item("Mid-Term Test", 15, 9)] };
  assert.equal(M.courseType(lab), "practical");
  const labNeeds = plain(M.endTermNeeds(lab));
  assert.equal(labNeeds.internalMax, 60);
  assert.equal(labNeeds.external, 40);
  assert.equal(labNeeds.targets[3].reach, labNeeds.targets[3].need <= 40);

  const hybrid = { items: [item("MST-1", 20, 10), item("Experiment-1", 30, 20)] };
  assert.equal(M.courseType(hybrid), "hybrid");
  assert.equal(M.endTermNeeds(hybrid), null, "no single split to plan with");
  assert.equal(M.endTermNeeds({ items: [] }), null);
});

test("the Marks tab: CGPA from the Result on both halves, and end-term needs only for the current session", () => {
  const result = { ...M.parseResultPage(fixture("result.html")), savedAt: Date.now() - 3600_000 };
  const subjects = [{ title: "Operating Systems", code: "24CST-205", items: [item("Assignment", 10, 9), item("MST-1", 20, 15)] }];
  const saved = { current: "26271", sessions: { 26271: { label: "CurrentSession-26271", savedAt: 2, subjects }, 25262: { label: "PreviousSession-25262", savedAt: 1, subjects } } };
  const html = A.renderMarks(saved, { result });
  assert.match(html, /<b>8\.28<\/b> CGPA/);
  assert.match(html, /End term, out of 60:/);
  const previous = A.renderMarks(saved, { result, session: "25262" });
  assert.doesNotMatch(previous, /End term, out of/);
  const gpa = A.renderGpa(null, result, [subjects], { now: new Date() });
  assert.match(gpa, /aria-label="Grades"/);
  assert.match(gpa, /<b>8\.28<\/b>/);
  assert.match(gpa, /SGPA by semester/);
  assert.match(A.renderGpa(null, null, [], {}), /Read from CUIMS/);
});

test("Result is read once when the Marks tab asks, paced like Marks View, and a CUIMS tab hands it over for free", async () => {
  const storage = memoryStorage({
    uid: "24BCS00000",
    password: "secret",
    resultWantedAt: MONDAY_11 - 1000,
    attendanceTimetable: { slots: A.parseTimetable(TIMETABLE_HTML), savedAt: MONDAY_11, session: "25262" },
    attendanceMeta: { reportId: "RID+/=", sessionId: "25262", at: MONDAY_11 },
    attendanceLeaves: { v: A.LEAVES_VERSION, apps: { dl: [], ml: [] }, pending: {}, dlAt: MONDAY_11, mlAt: MONDAY_11, checkedAt: MONDAY_11 },
  });
  const server = fakeCuims({ signedIn: true, pages: { "/result.aspx": fixture("result.html") } });
  let time = MONDAY_11;
  const bg = A.createDaemon({ storage, fetchImpl: server.fetchImpl, solveCaptcha: async () => "Ab12", now: () => time, sleep: async (ms) => (time += ms) });
  await bg.refresh("manual");
  assert.equal(server.state.requests.filter((line) => /result\.aspx/i.test(line)).length, 1);
  assert.equal(storage.data.attendanceResult.cgpa, 8.28);
  assert.equal(storage.data.attendanceResult.semesters.length, 2);
  assert.ok(storage.data.cuimsPageShapes.result.okAt > 0);

  time += 5 * 60_000;
  await bg.refresh("manual");
  assert.equal(server.state.requests.filter((line) => /result\.aspx/i.test(line)).length, 1, "not again until asked");

  const handed = await bg.ingestResultPage('<span id="x_lblCGPA">8.31</span>' + fixture("result.html").match(/<table cellspacing="0" rules="all" border="1" id="ContentPlaceHolder1_wucResult1_dlResult"[\s\S]*?<\/table>\s*<\/div>\s*<\/td>\s*<\/tr>\s*<\/tbody><\/table>/)[0]);
  assert.equal(handed.cgpa, 8.31);
  assert.equal(server.state.requests.filter((line) => /result\.aspx/i.test(line)).length, 1);
});

test("an open Result page hands over the grades and the CGPA only, once per change", () => {
  const html = fixture("result.html");
  const grid = { textContent: "Semester 2 8.78", outerHTML: html.match(/<table cellspacing="0" rules="all" border="1" id="ContentPlaceHolder1_wucResult1_dlResult"[\s\S]*?<\/tbody><\/table>\s*<\/div>\s*<\/td>\s*<\/tr>\s*<\/tbody><\/table>/)[0] };
  const cgpa = { textContent: "8.28", outerHTML: '<span id="ContentPlaceHolder1_wucResult1_lblCGPA">8.28</span>' };
  const sent = [];
  for (const build of ["firefox", "chrome"]) {
    const context = vm.createContext({
      document: { documentElement: null, body: null, addEventListener() {}, getElementById: () => null, querySelector: (selector) => (/_dlResult/.test(selector) ? grid : /_lblCGPA/.test(selector) ? cgpa : null), querySelectorAll() { return []; } },
      location: { pathname: "/result.aspx" },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      chrome: { storage: { onChanged: { addListener() {} }, local: { set() {} } }, runtime: { sendMessage: (message) => sent.push(message) } },
      Event: class {},
      console,
    });
    vm.runInContext(contentSource(build), context);
    vm.runInContext("shareResultPage(); shareResultPage();", context);
  }
  assert.equal(sent.length, 2, "once per build");
  assert.equal(sent[0].type, "cuims-clear:result-page");
  assert.doesNotMatch(sent[0].html, /TEST STUDENT|24BCS00000|imgStudent/);
  const read = M.parseResultPage(sent[0].html);
  assert.equal(read.cgpa, 8.28);
  assert.equal(read.semesters.length, 2);
});

test("every course in the real Marks View fixtures gets its type, and each says how its figure is made", () => {
  const types = {};
  for (const name of ["marks-current.html", "marks-previous.html"]) for (const subject of M.parseMarksPage(fixture(name)).subjects) types[subject.code] = M.courseType(subject);
  assert.deepEqual(types, {
    "24CSH-316": "hybrid", "24SMT-341": "theory", "24CST-302": "theory", "24TDT-312": "skills", "24TDP-311": "skills", "24CSP-304": "practical", "24CSP-305": "practical", "24CSH-301": "hybrid",
    "24CST-208": "theory", "24CST-205": "theory", "24TDT-292": "skills", "24CST-211": "", "24CSH-206": "hybrid", "24CSH-207": "hybrid", "24TDP-291": "skills", "24CSP-210": "practical", "24CSP-209": "practical", "24CSR-208": "",
  });
  const current = M.parseMarksPage(fixture("marks-current.html")).subjects;
  const soft = current.find((subject) => subject.code === "24TDP-311");
  assert.equal(M.endTermNeeds(soft), null, "skills have no theory split");
  assert.match(M.schemeNote(soft), /^Aptitude \/ Soft Skills: .* Not in CU's scheme, so counted at its maximum: Write X \(Soft Skills\), Presentation \(Soft Skills\)\. Read the lecture plans on CUIMS's My Courses page for this course's own weights\.$/);
  assert.match(M.schemeNote(current.find((subject) => subject.code === "24CSP-304")), /^Practical: experiments share 40/);
  assert.match(M.schemeNote(current.find((subject) => subject.code === "24CSH-316")), /no end-term figure/);
  const html = A.renderMarks({ current: "26271", sessions: { 26271: { label: "CurrentSession-26271", savedAt: 1, subjects: current } } }, {});
  assert.match(html, /class="mk-guess"/);
  assert.match(html, /class="mk-scheme">Theory: CU&#39;s internal 40|class="mk-scheme">Theory: CU's internal 40/);
});

test("latestSemester, comparePrediction, and internalsDecoder compute result diffs and relative-grading rows", () => {
  const result = M.parseResultPage(fixture("result.html"));
  const latest = plain(M.latestSemester(result));
  assert.equal(latest.sem, 2);
  assert.equal(latest.sgpa, 8.78);
  assert.equal(latest.cgpa, 8.28);
  near(latest.cgpaBefore, 7.78, "prior CGPA");
  near(latest.cgpaDelta, 0.5, "CGPA delta");
  assert.equal(latest.allPassed, true);
  assert.equal(M.gradeBand("A+"), "good");
  assert.equal(M.gradeBand("B+"), "ok");
  assert.equal(M.gradeBand("C"), "warn");
  assert.equal(M.gradeBand("F"), "bad");
  assert.equal(M.gradeBand("Qualified"), "quiet");

  // Match by code and by title; Qualified is skipped.
  const calc = {
    rows: [
      { code: "24CSH-103", title: "Data Structures", credits: "4", grade: "B" },
      { code: "", title: "Digital Electronics", credits: "3", grade: "A" },
      { code: "24CSP-105", title: "Programming Lab", credits: "2", grade: "A" },
    ],
  };
  const diff = plain(M.comparePrediction(calc, latest));
  assert.equal(diff.matched, 3);
  assert.equal(diff.exact, 1);
  assert.equal(diff.higher, 2);
  assert.equal(diff.lower, 0);
  assert.ok(diff.sgpaDelta > 0);
  assert.equal(diff.bestSurprise.code, "24CSH-103");
  assert.equal(M.comparePrediction({ rows: [{ code: "99XXX-999", title: "Unrelated", credits: "4", grade: "A" }] }, latest), null);

  // Internals decoder finds the matching session even when it is not current.
  const marksSaved = {
    current: "26272",
    sessions: {
      26272: { label: "CurrentSession-26272", subjects: [{ code: "24CST-401", title: "Compilers", items: [item("MST-1", 20, 15)] }] },
      26271: {
        label: "PreviousSession-26271",
        subjects: [
          { code: "24CSH-103", title: "Data Structures", items: [item("MST-1", 20, 14), item("Assignment", 10, 8)] },
          { code: "24CST-104", title: "Digital Electronics", items: [item("MST-1", 20, 19), item("Assignment", 10, 9)] },
        ],
      },
    },
  };
  const decoded = plain(M.internalsDecoder(marksSaved, latest));
  assert.equal(decoded.length, 2);
  assert.equal(decoded[0].code, "24CST-104", "sorted highest internal percent first");
  assert.equal(decoded[0].grade, "A");
  assert.equal(decoded[1].code, "24CSH-103");
  assert.equal(decoded[1].grade, "B+");
});

test("Result view: unseal hides grades until opened, Traffic Shield calms portal-busy, and slipPayload strips UID and obeys privacy modes", () => {
  const result = { ...M.parseResultPage(fixture("result.html")), savedAt: Date.now() - 120_000 };
  const latest = M.latestSemester(result);

  // Sealed: no spoiler of SGPA, CGPA, or grades.
  assert.equal(R.hasUnsealed(result, { seenSem: 1 }), true);
  assert.equal(R.hasUnsealed(result, { seenSem: 2 }), false);
  const sealedHtml = R.renderResult(result, { reveal: { seenSem: 1, unsealingSem: 0, revealed: [] } });
  assert.match(sealedHtml, /Semester 2 result is out/);
  assert.match(sealedHtml, /data-result-unseal="step"/);
  assert.doesNotMatch(sealedHtml, /8\.78|8\.28|Data Structures/);
  assert.match(R.renderSealedNotice(result, { seenSem: 1 }), /Semester 2 result is out/);
  assert.doesNotMatch(A.gpaTeaser(result, { sealed: true }), /8\.28/);

  // Step-by-step unsealing reveals only tapped courses and updates running SGPA.
  const stepHtml = R.renderResult(result, { reveal: { seenSem: 1, unsealingSem: 2, revealed: [0] } });
  assert.match(stepHtml, /1 of 4 revealed/);
  assert.match(stepHtml, /8\.00/, "running SGPA for B+ alone is 8.00");
  assert.match(stepHtml, /data-result-flip="1"/);
  assert.doesNotMatch(stepHtml, /8\.78/);

  // Traffic Shield on portal-busy / page-limit.
  const shieldHtml = R.renderWatch(result, { error: "CUIMS is busy.", code: "portal-busy", nextRefreshAt: Date.now() + 180_000, now: new Date() });
  assert.match(shieldHtml, /CUIMS is busy right now/);
  assert.match(shieldHtml, /Play Proxy Run while you wait/);

  // Revealed: hero, prediction diff, decoder, slip card, earlier semesters, and XSS escaped.
  const xssResult = structuredClone(result);
  xssResult.semesters[1].courses[0].title = "<img src=x>";
  const revealedHtml = R.renderResult(xssResult, {
    reveal: { seenSem: 2, unsealingSem: 0, revealed: [], slipMode: "summary" },
    calc: { rows: [{ code: "24CSH-103", title: "Data Structures", credits: "4", grade: "B" }] },
    marksSaved: { current: "1", sessions: { 1: { subjects: [{ code: "24CSH-103", title: "DS", items: [item("MST-1", 20, 16)] }] } } },
  });
  assert.match(revealedHtml, /Your call vs\. CUIMS/);
  assert.match(revealedHtml, /Internals → final grade/);
  assert.match(revealedHtml, /Shareable result slip/);
  assert.match(revealedHtml, /Earlier semesters/);
  assert.match(revealedHtml, /&lt;img src=x&gt;/);
  assert.doesNotMatch(revealedHtml, /<img src=x>/);

  // Slip payloads obey all 3 privacy modes and never contain UID or name.
  const full = plain(R.slipPayload(latest, "full"));
  assert.equal(full.sgpa, "8.78");
  assert.equal(full.cgpa, "8.28");
  assert.equal(full.courses.length, 4);
  assert.equal(JSON.stringify(full).includes("TEST STUDENT"), false);
  assert.equal(JSON.stringify(full).includes("24BCS00000"), false);

  const summary = plain(R.slipPayload(latest, "summary"));
  assert.equal(summary.sgpa, "8.78");
  assert.equal(summary.cgpa, "8.28");
  assert.deepEqual(summary.courses, []);

  const cleared = plain(R.slipPayload(latest, "cleared"));
  assert.equal(cleared.headline, "ALL CLEARED");
  assert.equal(cleared.sgpa, null);
  assert.equal(cleared.cgpa, null);
  assert.deepEqual(cleared.courses, []);
});
