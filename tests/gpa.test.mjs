// The GPA calculator: CU's ten-point SGPA and CGPA from typed rows, the
// Result page, or both; and the popup half that types into it. The browser
// test runs when Chrome is available (CHROME_BIN=/path/to/chrome npm test).
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";

const FILES = ["attendance-model.js", "attendance-view.js", "marks-model.js", "marks-view.js", "gpa-view.js"];
const context = vm.createContext({ URL, Intl, Date, Math, JSON, console });
for (const name of FILES) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const A = context.CuimsAttendance;
const M = context.CuimsMarks;
const plain = (value) => JSON.parse(JSON.stringify(value));
const near = (actual, expected, label = "") => assert.ok(Math.abs(actual - expected) < 1e-9, `${label} ${actual} ≠ ${expected}`);
const fixture = (name) => readFileSync(new URL(`./fixtures/cuims/${name}`, import.meta.url), "utf8");

test("SGPA: credits times grade points over credits; a row counts once it has both", () => {
  const rows = [
    { credits: "4", grade: "A" },
    { credits: " 2 ", grade: "a+" },
    { credits: "4", grade: "B+" },
    { credits: "3", grade: "" },
    { credits: "", grade: "B" },
    { credits: "", grade: "" },
    { credits: "1.5", grade: "F" },
  ];
  const semester = plain(M.sgpaOf(rows));
  near(semester.sgpa, (4 * 9 + 2 * 10 + 4 * 8 + 1.5 * 0) / 11.5);
  assert.equal(semester.credits, 11.5);
  assert.equal(semester.counted, 4, "F counts, at zero");
  assert.equal(semester.partial, 2, "credits without a grade, and a grade without credits");
  assert.equal(semester.typedCredits, 14.5, "a target plans over every credit typed");
  assert.equal(M.sgpaOf([]).sgpa, null);
  for (const bad of ["4.", "x", "-3", "0", "1e2", "41"]) assert.equal(M.sgpaOf([{ credits: bad, grade: "A" }]).sgpa, null, `credits ${JSON.stringify(bad)}`);
});

test("before this semester: CUIMS's Result wins, with its own CGPA; else typed semesters", () => {
  const result = M.parseResultPage(fixture("result.html"));
  const cuims = plain(M.pastOf(result, [{ sgpa: "5", credits: "100" }]));
  assert.equal(cuims.source, "cuims");
  assert.equal(cuims.credits, 18);
  assert.equal(cuims.cgpa, 8.28);
  near(cuims.points, 8.28 * 18);
  assert.deepEqual(cuims.semesters.map((semester) => [semester.sem, semester.sgpa, semester.credits]), [[1, 7.78, 9], [2, 8.78, 9]]);

  const typed = plain(M.pastOf(null, [{ sgpa: "7.9", credits: "22" }, { sgpa: "8.3", credits: "24" }, { sgpa: "11", credits: "20" }, { sgpa: "9", credits: "" }]));
  assert.equal(typed.source, "typed");
  assert.equal(typed.credits, 46, "an SGPA over 10, or no credits, is left out");
  near(typed.cgpa, (7.9 * 22 + 8.3 * 24) / 46);
  assert.equal(M.pastOf(null, []).source, "none");
  assert.equal(M.pastOf({ semesters: [{ sem: 1, sgpa: null, courses: [{ code: "X", credits: 1, grade: "Qualified" }] }] }).source, "none", "only ungraded courses");
});

test("the CGPA a semester leaves, and the SGPA a target CGPA needs", () => {
  const past = M.pastOf(null, [{ sgpa: "7.9", credits: "22" }, { sgpa: "8.3", credits: "24" }]);
  const semester = M.sgpaOf([{ credits: "4", grade: "A" }, { credits: "2", grade: "A+" }, { credits: "4", grade: "B+" }, { credits: "4", grade: "" }]);
  const outlook = plain(M.gpaOutlook(past, semester, "8.5"));
  near(outlook.after, (373 + 88) / 56);
  near(outlook.change, (373 + 88) / 56 - 373 / 46);
  near(outlook.need.sgpa, (8.5 * 60 - 373) / 14, "over all 14 credits typed");
  assert.equal(outlook.need.reach, true);
  assert.equal(M.gpaOutlook(past, semester, "9.5").need.reach, false);
  assert.equal(M.gpaOutlook(past, semester, "").need, null);
  assert.equal(M.gpaOutlook(past, semester, "10.5").need, null);
  assert.equal(M.gpaOutlook(M.pastOf(null, []), semester, "8").need, null, "nothing before: no plan");
  assert.equal(M.gpaOutlook(past, M.sgpaOf([]), "8").after, null);
  near(M.gpaOutlook(past, semester, "1").need.sgpa, 0, "never below zero");
});

test("the first rows: the fuller list of this session's subjects, minus what the Result graded", () => {
  const result = { semesters: [{ sem: 1, courses: [{ code: "24CST-101", credits: 4, grade: "A" }] }] };
  const marks = [{ title: "Computer Networks", code: "24CST-302" }];
  const report = [
    { title: "Computer Networks", code: "24CST302" },
    { title: "Old course", code: "24CST101" },
    { title: "  Competitive   Coding-II ", code: "24CSP-305" },
    { title: "Competitive Coding-II", code: "24CSP-305" },
    { title: "", code: "24X-1" },
  ];
  assert.deepEqual(plain(M.gpaSeed(result, [marks, report])).map((row) => [row.title, row.code, row.credits, row.grade]), [
    ["Computer Networks", "24CST302", "", ""],
    ["Competitive Coding-II", "24CSP-305", "", ""],
  ]);
  assert.deepEqual(plain(M.gpaSeed(null, [marks, []])).map((row) => row.title), ["Computer Networks"], "a tie keeps the first");
  assert.deepEqual(plain(M.gpaSeed(null, [])), []);
});

test("the GPA half: seeded rows until the first edit, typed rows after, every string escaped", () => {
  const seeded = A.renderGpa(null, null, [[{ title: "<b>OS</b>", code: "24CST-205" }]], { now: new Date() });
  assert.match(seeded, /value="&lt;b&gt;OS&lt;\/b&gt;"/);
  assert.doesNotMatch(seeded, /<b>OS<\/b>/);
  assert.match(seeded, /Give each subject its credits/);
  assert.doesNotMatch(seeded, /data-gpa-reset/, "nothing to start over from");
  assert.match(seeded, /Read from CUIMS/);
  const blank = A.renderGpa(null, null, [], { hasLogin: false });
  assert.equal((blank.match(/class="gpa-row"/g) || []).length, 4, "four blank rows when nothing was read");
  assert.doesNotMatch(blank, /data-result-refresh/, "no login, no read");

  const calc = { edited: true, target: "8.4", rows: [{ title: "Networks", credits: "4", grade: "A" }, { title: "Lab", credits: "2", grade: "A+" }], past: [{ sgpa: "8", credits: "20" }] };
  const html = A.renderGpa(calc, null, [[{ title: "Ignored", code: "X" }]], {});
  assert.doesNotMatch(html, /Ignored/);
  assert.match(html, /<p class="fc-big">9\.33<\/p>/);
  assert.match(html, /CGPA after<\/span>\s*<strong>8\.31<\/strong>/);
  assert.match(html, /\+0\.31 from 8\.00/);
  assert.match(html, /needs an SGPA of 9\.73 over 6 credits/);
  assert.match(html, /<option value="A" selected>/);
  assert.match(html, /data-gpa-reset/);
  assert.match(A.renderGpa({ ...calc, target: "9" }, null, [], {}), /Out of reach this semester/);

  const result = { ...M.parseResultPage(fixture("result.html")), savedAt: Date.now() - 60_000 };
  const fromCuims = A.renderGpa(calc, result, [], { now: new Date() });
  assert.match(fromCuims, /So far, from CUIMS/);
  assert.match(fromCuims, /<b>8\.28<\/b>/);
  assert.doesNotMatch(fromCuims, /data-gpa-past=/, "typed semesters give way to the Result");
});

test("the Internals half points at the calculator instead of repeating the Grades card", () => {
  const saved = { current: "1", sessions: { 1: { label: "CurrentSession-1", savedAt: 1, subjects: [{ title: "OS", code: "X", items: [{ name: "MST-1", max: 20, got: 15, absent: false }] }] } } };
  const result = M.parseResultPage(fixture("result.html"));
  const html = A.renderMarks(saved, { result });
  assert.match(html, /class="gpa-teaser" data-marks-part="gpa"/);
  assert.match(html, /<b>8\.28<\/b> CGPA/);
  assert.doesNotMatch(html, /aria-label="Grades"/);
  assert.match(A.renderMarks(null, {}), /SGPA &amp; CGPA/);
  assert.match(A.marksPartSwitch("gpa"), /data-marks-part="gpa" aria-checked="true"/);
});

// ---- the popup itself ----

const CHROME = process.env.CHROME_BIN;
const browserTest = CHROME && existsSync(CHROME) ? test : test.skip;

browserTest("popup: typing keeps the caret, the figures follow, and what was typed is there next time", async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, enableExtensions: true, args: process.getuid?.() === 0 ? ["--no-sandbox"] : [] });
  try {
    const id = await browser.installExtension(path.resolve("outputs/cuims-clear-chrome"));
    const target = await browser.waitForTarget((item) => item.type() === "service_worker" && item.url().startsWith(`chrome-extension://${id}`));
    const worker = await target.worker();
    // No login is saved, so nothing reads; and nothing could reach CUIMS.
    await worker.evaluate(() => {
      globalThis.fetch = async () => new Response("offline", { status: 503 });
      return chrome.storage.local.set({
        popupView: "marks",
        marksPart: "gpa",
        rateNudge: { done: true },
        attendanceSnapshot: { fetchedAt: new Date().toISOString(), subjects: [{ code: "24CST-302", title: "Computer Networks", attended: 1, delivered: 1 }, { code: "24CSP-305", title: "Competitive Coding-II", attended: 1, delivered: 1 }] },
      });
    });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewport({ width: 368, height: 600 });
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.waitForSelector("#gpa-r1-grade");
    assert.deepEqual(await page.$$eval(".gpa-title", (nodes) => nodes.map((node) => node.value)), ["Computer Networks", "Competitive Coding-II"]);

    await page.click("#gpa-r0-credits");
    await page.keyboard.type("4");
    await page.select("#gpa-r0-grade", "A");
    await page.click("#gpa-r1-credits");
    await page.keyboard.type("12");
    // The caret stays in the field, between keystrokes, after the figures change.
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type(".5");
    assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.activeElement.value, document.activeElement.selectionStart]), ["gpa-r1-credits", "1.52", 3]);
    await page.keyboard.press("End");
    for (let i = 0; i < 4; i += 1) await page.keyboard.press("Backspace");
    await page.keyboard.type("2");
    await page.select("#gpa-r1-grade", "A+");
    assert.equal(await page.$eval(".gpa-hero .fc-big", (node) => node.textContent), "9.33");

    // Earlier semesters, typed, give a CGPA after this one and a plan.
    await page.click("#gpa-p0-sgpa");
    await page.keyboard.type("8");
    await page.click("#gpa-p0-credits");
    await page.keyboard.type("20");
    await page.click("#gpa-target");
    await page.keyboard.type("8.2");
    assert.equal(await page.$eval(".gpa-verdict strong", (node) => node.textContent), "8.31");
    assert.equal(await page.$eval(".gpa-need", (node) => node.textContent), "needs an SGPA of 8.87 over 6 credits.");
    assert.equal(await page.evaluate(() => document.activeElement.id), "gpa-target");

    // Add and remove a subject.
    await page.click("[data-gpa-add]");
    assert.equal(await page.evaluate(() => document.activeElement.id), "gpa-r2-title");
    await page.keyboard.type("Elective");
    await page.click('[data-gpa-remove="2"]');
    assert.equal(await page.$$eval(".gpa-rows .gpa-title", (nodes) => nodes.length), 2);

    // Reopened: everything typed is still there.
    await page.reload();
    await page.waitForSelector("#gpa-r1-grade");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[data-gpa-field]")].map((node) => node.value)), ["Computer Networks", "4", "A", "Competitive Coding-II", "2", "A+", "8.2", "8", "20"]);
    assert.equal(await page.$eval(".gpa-hero .fc-big", (node) => node.textContent), "9.33");

    // Internals and back; Start over goes back to this session's subjects.
    await page.click('[data-marks-part="internals"]');
    await page.waitForSelector(".gpa-teaser");
    await page.click(".gpa-teaser");
    await page.waitForSelector("[data-gpa-reset]");
    await page.click("[data-gpa-reset]");
    assert.deepEqual(await page.$$eval("[data-gpa-field=credits][data-gpa-row]", (nodes) => nodes.map((node) => node.value)), ["", ""]);

    // A new student's reads clear what the last one typed.
    await worker.evaluate(() => chrome.storage.local.set({ gpaCalc: null }));
    await page.waitForFunction(() => document.querySelector("#gpa-target")?.value === "");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
