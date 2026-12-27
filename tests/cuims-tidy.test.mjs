import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const read = (name) => readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8");
const context = vm.createContext({});
for (const name of ["attendance-parse.js", "attendance-model.js"]) vm.runInContext(read(name), context);
const A = context.CuimsAttendance;

// CUIMS's timetable as served since October 2026: grdMain, rows in CUIMS's
// own (not chronological) order, and the course list as grdCourseDetail.
// Invented teachers and rooms.
const NEW_TIMETABLE = `
<div class="form_header">My Time Table</div>
<div><div>
<table class="table table-bordered table-hover" id="grdMain">
  <tbody>
    <tr><th scope="col">Timing</th><th scope="col">Mon</th><th scope="col">Tue</th><th scope="col">Wed</th><th scope="col">Sat</th></tr>
    <tr><td>12:50 - 1:40 PM</td><td>&nbsp;</td><td>&nbsp;</td><td>24CSP-305:P::GP-A: By Asha Rao(E10001) at Block-C1-307
</td><td>&nbsp;</td></tr>
    <tr><td>1:40 - 2:30 PM</td><td>24SMT-341:L::GP-All: By Ravi Kumar(E10002) at Block-B1-314
</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
    <tr><td>09:30 - 10:20 AM</td><td>24CSP-305:P::GP-A: By Asha Rao(E10001) at Block-C1-307
</td><td>24CST-302:L::GP-All: By Meena Iyer(E10003) at Block-B1-405-A
</td><td>&nbsp;</td><td>&nbsp;</td></tr>
  </tbody>
</table>
</div></div>
<table id="ContentPlaceHolder1_grdCourseDetail">
  <tr><th>Course Code</th><th>Title</th></tr>
  <tr><td>24CSP-305</td><td>Competitive Coding-II</td></tr>
  <tr><td>24SMT-341</td><td>Probability and Statistics</td></tr>
  <tr><td>24CST-302</td><td>Computer Networks</td></tr>
</table>`;

test("the timetable parses from CUIMS's grdMain markup", () => {
  const slots = A.parseTimetable(NEW_TIMETABLE);
  assert.equal(slots.length, 4);
  const coding = slots.find((slot) => slot.weekday === "wed");
  assert.deepEqual({ ...coding }, { weekday: "wed", start: 770, end: 820, shortCode: "24CSP-305", title: "Competitive Coding-II", kind: "P", room: "C1-307", teacher: "Asha Rao", group: "A" });
  assert.equal(slots.find((slot) => slot.weekday === "tue").title, "Computer Networks");
});

test("both timetable markups count as a timetable, so no extra postback is sent", () => {
  assert.equal(A.hasTimetable(NEW_TIMETABLE), true);
  assert.equal(A.hasTimetable('<table id="ContentPlaceHolder1_gvMyTimeTable"><tr><td>x</td></tr></table>'), true);
  assert.equal(A.hasTimetable("<p>Session expired</p>"), false);
});

for (const build of ["chrome", "firefox"]) {
  test(`${build}: the new timetable needs one GET and no postback`, async () => {
    const sandbox = vm.createContext({ URL });
    for (const name of ["attendance-parse.js", "attendance-model.js", "attendance-client.js"]) {
      vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-${build}/${name}`, import.meta.url), "utf8"), sandbox);
    }
    const calls = [];
    const slots = await sandbox.CuimsAttendance.readTimetable(async (url, options) => {
      calls.push({ url, options });
      return { url, html: NEW_TIMETABLE };
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options?.method, undefined);
    // Followed, so a refusal (error.html) and a sign-out (the login page)
    // are told apart; createRequest still never follows one while a CUIMS
    // tab is on the login flow.
    assert.equal(calls[0].options?.manual, undefined);
    assert.equal(slots.length, 4);
  });
}

test("both manifests load the tidy layer on CUIMS, after the model it uses", () => {
  for (const build of ["firefox", "chrome"]) {
    const manifest = JSON.parse(readFileSync(new URL(`../outputs/cuims-clear-${build}/manifest.json`, import.meta.url), "utf8"));
    const entry = manifest.content_scripts.find((script) => script.js.includes("cuims-tidy.js"));
    assert.ok(entry, build);
    assert.deepEqual(entry.matches, ["https://students.cuchd.in/*"]);
    // The calendar (holidays, last teaching day), the .ics export and the
    // marks model come before the layer that uses them; the Duty Leave and
    // Medical Leave cards after it, on the same models.
    assert.deepEqual(entry.js, ["attendance-model.js", "academic-calendar.js", "calendar-export.js", "marks-model.js", "cuims-tidy.js", "duty-leave.js", "medical-leave.js", "lecture-plan.js", "my-courses.js"]);
    // The signature themes' portal styles ride along; each only applies under its signature.
    assert.deepEqual(entry.css, ["cuims-tidy.css", "founders-cuims.css", "chalk-cuims.css", "alpine-cuims.css", "nutcracker-cuims.css"]);
    assert.equal(entry.all_frames, undefined, `${build}: top frame only`);
  }
});

test("the tidy switch is in Settings and on by default", () => {
  assert.match(read("popup.html"), /data-key="cuimsTidy"/);
  assert.match(read("popup.js"), /cuimsTidy: true,/);
});

// The theme engine reads a tinted grey as an accent and recolours it; the
// tidy greys must stay neutral (HSL saturation under 0.2, or near white).
test("tidy greys stay neutral for the CUIMS theme engine", () => {
  const css = read("cuims-tidy.css");
  for (const name of ["line", "line-strong", "soft", "muted"]) {
    const hex = css.match(new RegExp(`--cc-${name}: (#[0-9a-f]{6});`))[1];
    const [r, g, b] = hex.match(/\w\w/g).map((value) => parseInt(value, 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const s = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
    assert.ok(s < 0.2 || l > 0.96, `--cc-${name} ${hex} saturation ${s.toFixed(2)}`);
  }
});

test("cuims-tidy.css enforces left-aligned components, hides .cc-res in print, and keeps cc-pulse GPU-only", () => {
  const css = read("cuims-tidy.css");
  assert.match(css, /\[data-cc-own\]\s*\{[^}]*text-align:\s*left\s*;/);
  assert.match(css, /html\.cc-tidy\s+\.cc-res\s*\{[^}]*text-align:\s*left\s*;/);
  assert.match(css, /@media print\s*\{[^}]*\.cc-res[^}]*display:\s*none\s*!important/);
  const pulse = css.match(/@keyframes\s+cc-pulse\s*\{([\s\S]*?\n)\}/);
  assert.ok(pulse, "@keyframes cc-pulse exists");
  assert.doesNotMatch(pulse[1], /box-shadow\s*:/i, "cc-pulse must not animate box-shadow");
  assert.match(pulse[1], /transform\s*:/i, "cc-pulse animates transform");
});

// The page behaviour itself, in real browsers when they are available:
// CHROME_BIN=/path/to/chrome FIREFOX_BIN=/path/to/firefox npm test
const BROWSERS = [
  ["Chrome", "chrome", process.env.CHROME_BIN],
  ["Firefox", "firefox", process.env.FIREFOX_BIN],
];

const MARKS = `
<div id="accordion">
  <h3 class="ui-accordion-header"><span class="ui-icon"></span>  Computer Networks (24CST-302)</h3>
  <div class="ui-accordion-content"><table><thead><tr><th>Exam</th><th>Max</th><th>Got</th></tr></thead>
    <tbody><tr><td>MST-1</td><td>20</td><td>18.5</td></tr><tr><td>Quiz</td><td>5</td><td>4</td></tr><tr><td>Assignment</td><td>10</td><td>Not posted</td></tr></tbody></table></div>
  <h3 class="ui-accordion-header"><span class="ui-icon"></span>  Aptitude (24TDT-312)</h3>
  <div class="ui-accordion-content"><table><tbody></tbody></table></div>
  <h3 class="ui-accordion-header"><span class="ui-icon"></span>  Salesforce-I (24CSH-316)</h3>
  <div class="ui-accordion-content"><table><tbody><tr><td>Practical Test-1</td><td>30</td><td>ABSENT</td></tr><tr><td>Mid Term</td><td>15</td><td>14</td></tr></tbody></table></div>
</div>
<table id="SortTable"><tbody>
  <tr><td data-label="Course Code:">A</td><td data-label="Eligible Delivered:">40</td><td data-label="Eligible Percentage:">72.5</td></tr>
  <tr><td data-label="Course Code:">B</td><td data-label="Eligible Delivered:">40</td><td data-label="Eligible Percentage:">91</td></tr>
  <tr><td data-label="Course Code:">C</td><td data-label="Eligible Delivered:">0</td><td data-label="Eligible Percentage:">0</td></tr>
</tbody></table>
<table class="table" id="ContentPlaceHolder1_wucStudentDateSheet_gvStudentDateSheet"><tbody>
  <tr><th>Exam Type</th><th>datesheettype</th><th>Course code</th><th>Course Name</th><th>UID</th><th>New SlotNo</th><th>Exam Date</th><th>Exam Timing</th><th>Exam Venue</th><th>Mode OF Exam</th></tr>
  <tr><td>Regular</td><td>MST-2</td><td>24CSE-341</td><td>INTRODUCTION TO IOT AND AI/ML</td><td>24BCS10000</td><td>&nbsp;</td><td>02 Oct 2026</td><td>15:00</td><td>B1</td><td>Offline</td></tr>
  <tr><td>Regular</td><td>MST-2</td><td>24TDT-312</td><td>APTITUDE-III</td><td>24BCS10000</td><td>&nbsp;</td><td>01 Oct 2026</td><td>15:00</td><td><a href="https://example.test/exam">Online Exam Link</a></td><td>Online-CBT</td></tr>
  <tr><td>Regular</td><td>MST-2</td><td>24CSH-301</td><td>PROJECT BASED LEARNING IN JAVA</td><td>24BCS10000</td><td>&nbsp;</td><td>01 Oct 2026</td><td>12:30</td><td>B1</td><td>Offline</td></tr>
  <tr><td>Regular</td><td>MST-1</td><td>24CST-302</td><td>COMPUTER NETWORKS</td><td>24BCS10000</td><td>&nbsp;</td><td>25 Aug 2026</td><td>12:30</td><td>B1</td><td>Offline</td></tr>
</tbody></table>
<table id="fullreport"><tbody>
  <tr><td data-label="Attendance">Present</td></tr>
  <tr><td data-label="Attendance">Absent</td></tr>
  <tr><td data-label="Attendance">Absent(Duty Leave)</td></tr>
  <tr><td data-label="Attendance">Present</td></tr>
</tbody></table>`;

for (const [label, kind, executablePath] of BROWSERS) {
const browserTest = executablePath && existsSync(executablePath) ? test : test.skip;
browserTest(`${label}: the tidy layer orders the week, marks today and now, totals marks, tallies a subject, lists upcoming exams, and steps aside when off`, async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const browser = await puppeteer.launch({ browser: kind, executablePath, headless: true, ...(kind === "chrome" ? { args: ["--no-sandbox"] } : {}) });
  try {
    const page = await browser.newPage();
    // Wednesday 30 Sep 2026, 13:00 IST: the 12:50 lab is in progress.
    const now = Date.UTC(2026, 8, 30, 7, 30);
    await page.evaluateOnNewDocument((frozen) => {
      const Real = Date;
      globalThis.Date = class extends Real {
        constructor(...args) { super(...(args.length ? args : [frozen])); }
        static now() { return frozen; }
      };
      const listeners = [];
      const data = { cuimsTidy: true, attendanceGoal: "standard" };
      globalThis.chrome = {
        storage: {
          local: { get: (defaults, cb) => cb({ ...defaults, ...data }) },
          onChanged: { addListener: (fn) => listeners.push(fn) },
        },
      };
      globalThis.__flip = (value) => listeners.forEach((fn) => fn({ cuimsTidy: { newValue: value } }, "local"));
    }, now);
    await page.goto("about:blank");
    const SIDEBAR = `<div id="uims_sidebar"><ul id="menu-content">
      <li data-toggle="collapse" data-target="#3563"><a class="a-uims-nav" href="javascript:void(0);">Academics</a></li>
      <ul id="3563" class="sub-menu collapse"><li><a class="a-uims-nav" href="frmMyTimeTable.aspx">My Time Table</a></li><li><a class="a-uims-nav" href="frmMyCourse.aspx">My Courses</a></li></ul>
    </ul></div><div id="loader-wrapper"></div>`;
    await page.setContent(`<html><head><style>${read("cuims-tidy.css")}</style></head><body>${SIDEBAR}<div class="inner-wrapper">${NEW_TIMETABLE}${MARKS}</div></body></html>`);
    await page.evaluate(read("attendance-model.js"));
    await page.evaluate(read("marks-model.js"));
    // The timetable is only rebuilt on its own page; hand the script that URL.
    await page.evaluate((source) => new Function("location", source)(new URL("https://students.cuchd.in/frmMyTimeTable.aspx")), read("cuims-tidy.js"));

    const view = await page.evaluate(() => ({
      times: [...document.querySelectorAll(".cc-tt-grid tbody .cc-tt-start")].map((cell) => cell.textContent),
      heads: [...document.querySelectorAll(".cc-tt-grid thead th")].map((cell) => cell.firstChild.textContent),
      today: document.querySelector(".cc-tt-grid thead th.is-today")?.firstChild.textContent,
      now: [...document.querySelectorAll(".cc-class.is-now .cc-class-title")].map((node) => node.textContent),
      line: document.querySelector(".cc-tt-hero").textContent,
      stops: [...document.querySelectorAll(".cc-stop")].map((stop) => stop.className),
      weekHead: document.querySelector(".cc-tt-week-title")?.textContent,
      exportIn: Boolean(document.querySelector(".cc-tt-week [data-cc-export='classes']")),
      originalHidden: getComputedStyle(document.getElementById("grdMain")).display === "none",
      // Every card holds its own text and sits inside its cell (in Firefox,
      // cards once collapsed and their text ran over the next row).
      spilled: [...document.querySelectorAll(".cc-tt-grid td .cc-class")].filter((card) => {
        const box = card.getBoundingClientRect();
        const cell = card.closest("td").getBoundingClientRect();
        const text = card.lastElementChild.getBoundingClientRect();
        return text.bottom > box.bottom + 1 || box.bottom > cell.bottom + 1;
      }).length,
      scores: [...document.querySelectorAll(".cc-score")].map((chip) => chip.textContent),
      code: document.querySelector(".cc-code")?.textContent,
      low: [...document.querySelectorAll("#SortTable td.is-low")].map((cell) => cell.textContent),
      ok: [...document.querySelectorAll("#SortTable td.is-ok")].map((cell) => cell.textContent),
      tally: document.querySelector(".cc-tally")?.textContent,
      revealed: document.body.classList.contains("loaded"),
      here: [...document.querySelectorAll("#menu-content .cc-here")].map((link) => link.textContent),
      hereGroup: document.querySelector("#menu-content li.cc-here-group")?.textContent,
      exams: [...document.querySelectorAll(".cc-ds-exam")].map((item) => [item.querySelector(".cc-ds-count").textContent, item.querySelector(".cc-ds-name").textContent, item.querySelector(".cc-ds-meta").textContent, item.querySelector(".cc-ds-link")?.href || ""]),
      dsRows: [...document.querySelectorAll('table[id$="gvStudentDateSheet"] tr')].slice(1).map((row) => row.className),
      dsShown: [...document.querySelectorAll('table[id$="gvStudentDateSheet"] th')].filter((cell) => getComputedStyle(cell).display !== "none").map((cell) => cell.textContent),
      marks: [...document.querySelectorAll("#fullreport td.cc-mark")].map((cell) => cell.className.replace("cc-mark ", "")),
    }));
    assert.deepEqual(view.times, ["9:30 AM", "12:50 PM", "1:40 PM"]);
    // Saturday has no classes, so it is dropped.
    assert.deepEqual(view.heads, ["Time", "Mon", "Tue", "Wed"]);
    assert.equal(view.today, "Wed");
    assert.deepEqual(view.now, ["Competitive Coding‑II"]);
    // The hero: what is on now, where, and for how long; the day as a line.
    assert.match(view.line, /^Now/);
    assert.match(view.line, /Competitive Coding\u2011II/);
    assert.match(view.line, /C1-307/);
    assert.match(view.line, /ends in40 min12:50 PM – 1:40 PM/);
    // One class today: no line of stops, just the class.
    assert.deepEqual(view.stops, []);
    assert.match(view.weekHead, /^This week/);
    assert.equal(view.exportIn, true, "Add to calendar sits on the week");
    assert.equal(view.originalHidden, true);
    assert.equal(view.spilled, 0);
    // Each chip is its subject weighted the way CU counts internal marks.
    // Unposted marks are left out; a subject with none has no chip. An
    // ABSENT is a zero for its whole kind (experiments, worth 40 to the lab
    // test's 15), not a test left out.
    assert.deepEqual(view.scores, ["90.0%", "25.5%"]);
    assert.equal(view.code, "24CST-302");
    assert.deepEqual(view.low, ["72.5"]);
    assert.deepEqual(view.ok, ["91"]);
    // Shown at once, not a second after CUIMS is ready; the sidebar knows where we are.
    assert.equal(view.revealed, true);
    assert.deepEqual(view.here, ["My Time Table"]);
    assert.equal(view.hereGroup, "Academics");
    // Exams still to come, nearest first, with a countdown; past ones dimmed;
    // the own-UID and empty columns hidden.
    assert.deepEqual(view.exams, [
      ["Tomorrow", "Project Based Learning in Java", "MST\u20112 · 12:30 PM · B1 · Offline", ""],
      ["Tomorrow", "Aptitude-III", "MST\u20112 · 3:00 PM · Online\u2011CBT", "https://example.test/exam"],
      ["in 2 days", "Introduction to IoT and AI/ML", "MST\u20112 · 3:00 PM · B1 · Offline", ""],
    ]);
    assert.deepEqual(view.dsRows, ["", "cc-ds-next", "cc-ds-next", "cc-ds-past"]);
    assert.deepEqual(view.dsShown, ["Exam Type", "datesheettype", "Course code", "Course Name", "Exam Date", "Exam Timing", "Exam Venue", "Mode OF Exam"]);
    // Leave is told apart from a plain absence.
    assert.equal(view.tally, "4 classes · 2 present · 1 absent · 1 on leave");
    assert.deepEqual(view.marks, ["is-present", "is-absent", "is-leave", "is-present"]);

    await page.evaluate(() => globalThis.__flip(false));
    const off = await page.evaluate(() => ({
      tidy: document.documentElement.classList.contains("cc-tidy"),
      original: getComputedStyle(document.getElementById("grdMain")).display,
      view: getComputedStyle(document.querySelector(".cc-tt")).display,
      chip: getComputedStyle(document.querySelector(".cc-score")).display,
    }));
    assert.deepEqual(off, { tidy: false, original: "table", view: "none", chip: "none" });

    // An UpdatePanel can correct exam details without changing its date,
    // start time or course code. The cards must use the replacement data.
    await page.evaluate(() => {
      const table = document.querySelector('table[id$="gvStudentDateSheet"]');
      const replacement = table.cloneNode(true);
      replacement.rows[1].cells[3].textContent = "UPDATED COURSE NAME";
      replacement.rows[1].cells[8].textContent = "C2-101";
      replacement.rows[2].cells[1].textContent = "MST-3";
      replacement.rows[2].cells[8].querySelector("a").href = "https://example.test/corrected-exam";
      replacement.rows[2].cells[9].textContent = "Online";
      table.replaceWith(replacement);
    });

    // Back on: the view is rebuilt once, with Now current again.
    await page.evaluate(() => globalThis.__flip(true));
    const back = await page.evaluate(() => ({
      tidy: document.documentElement.classList.contains("cc-tidy"),
      views: document.querySelectorAll(".cc-tt").length,
      now: document.querySelectorAll(".cc-class.is-now").length,
    }));
    assert.deepEqual(back, { tidy: true, views: 1, now: 1 });
    const corrected = await page.evaluate(() => [...document.querySelectorAll(".cc-ds-exam")].map((item) => ({
      name: item.querySelector(".cc-ds-name").textContent,
      meta: item.querySelector(".cc-ds-meta").textContent,
      href: item.querySelector(".cc-ds-link")?.href || "",
    })));
    assert.equal(corrected[1].href, "https://example.test/corrected-exam");
    assert.equal(corrected[1].meta, "MST\u20113 · 3:00 PM · Online");
    assert.equal(corrected[2].name, "Updated Course Name");
    assert.match(corrected[2].meta, /C2\u2011101/);

    // CUIMS can edit an existing grid instead of replacing the table.
    await page.evaluate(() => {
      const cell = document.getElementById("grdMain").rows[1].cells[3];
      const text = document.createElement("span");
      text.textContent = cell.textContent.replace("Block-C1-307", "Block-D2-204");
      cell.replaceChildren(text);
    });
    await page.waitForFunction(() => document.querySelector(".cc-class.is-now .cc-class-meta")?.textContent.includes("D2-204"));
    assert.match(await page.$eval(".cc-tt-hero", (line) => line.textContent), /D2-204/);

    await page.evaluate(() => {
      const table = document.querySelector('table[id$="gvStudentDateSheet"]');
      const replacement = table.cloneNode(true);
      replacement.rows[2].cells[8].querySelector("a").href = "https://example.test/latest-exam";
      table.replaceWith(replacement);
    });
    await page.waitForFunction(() => document.querySelector(".cc-ds-link")?.href === "https://example.test/latest-exam");

    await page.evaluate(() => {
      const table = document.querySelector('table[id$="gvStudentDateSheet"]');
      table.rows[2].cells[8].querySelector("a").href = "https://example.test/live-correction";
      document.getElementById("grdMain").rows[1].cells[3].querySelector("span").firstChild.nodeValue =
        "24CSP-305:P::GP-A: By Asha Rao(E10001) at Block-E1-101";
    });
    await page.waitForFunction(() => document.querySelector(".cc-ds-link")?.href === "https://example.test/live-correction"
      && document.querySelector(".cc-class.is-now .cc-class-meta")?.textContent.includes("E1-101"));

    await page.evaluate(() => {
      const grid = document.getElementById("grdMain");
      for (const row of [...grid.rows].slice(1)) row.remove();
      const exams = document.querySelector('table[id$="gvStudentDateSheet"]');
      for (const row of [...exams.rows].slice(1)) row.remove();
    });
    await page.waitForFunction(() => !document.querySelector(".cc-tt, .cc-ds"));
    assert.equal(await page.$eval("#grdMain", (grid) => getComputedStyle(grid).display), "table");

    // Result (result.aspx): CGPA-first 3-zone hero, SGPA bars, CGPA target strip, grade badges,
    // left alignment under text-align:center parent, Session skip, and staged provisional result.
    const resultHtml = readFileSync(new URL("./fixtures/cuims/result.html", import.meta.url), "utf8");
    const resultPage = await browser.newPage();
    await resultPage.evaluateOnNewDocument(() => {
      const listeners = [];
      globalThis.chrome = {
        storage: {
          local: { get: (defaults, cb) => cb({ ...defaults, cuimsTidy: true }) },
          onChanged: { addListener: (fn) => listeners.push(fn) },
        },
      };
      globalThis.__flip = (value) => listeners.forEach((fn) => fn({ cuimsTidy: { newValue: value } }, "local"));
    });
    await resultPage.goto("about:blank");
    await resultPage.setContent(resultHtml.replace("</head>", `<style>.dvResult { text-align: center; } ${read("cuims-tidy.css")}</style></head>`));
    await resultPage.evaluate(read("attendance-model.js"));
    await resultPage.evaluate(read("marks-model.js"));
    await resultPage.evaluate((source) => new Function("location", source)(new URL("https://students.cuchd.in/result.aspx")), read("cuims-tidy.js"));

    const resView = await resultPage.evaluate(() => ({
      cgpaBig: document.querySelector(".cc-res-cgpa .cc-mk-big b")?.textContent || "",
      cgpaDelta: document.querySelector(".cc-res-cgpa .cc-res-delta")?.textContent || "",
      semText: document.querySelector(".cc-res-sem")?.textContent || "",
      semVal: document.querySelector(".cc-res-sem .cc-res-sem-val")?.textContent || "",
      mix: document.querySelector(".cc-res-sem .cc-res-mix")?.textContent || "",
      cgpaAlign: getComputedStyle(document.querySelector(".cc-res-cgpa")).textAlign,
      semAlign: getComputedStyle(document.querySelector(".cc-res-sem")).textAlign,
      hasBars: document.querySelector(".cc-res-hero")?.classList.contains("has-bars"),
      bars: [...document.querySelectorAll(".cc-res-bars li")].map((li) => li.textContent),
      targets: [...document.querySelectorAll(".cc-res-targets li")].map((li) => li.textContent),
      bands: [...document.querySelectorAll('table[id$="_Repeater1_0"] td.cc-grade-cell')].map((td) => [td.textContent.trim(), td.dataset.ccGradeBand]),
    }));
    assert.equal(resView.cgpaBig, "8.28", "CGPA is the primary .cc-mk-big figure");
    assert.equal(resView.cgpaDelta, "+0.50 from 7.78");
    assert.match(resView.semText, /Semester 2 · latest/);
    assert.match(resView.semVal, /8\.78 SGPA/);
    assert.ok(resView.mix.includes("1 A+"), `grade mix shown: ${resView.mix}`);
    assert.equal(resView.cgpaAlign, "left", ".cc-res-cgpa stays left-aligned under .dvResult{text-align:center}");
    assert.equal(resView.semAlign, "left", ".cc-res-sem stays left-aligned under .dvResult{text-align:center}");
    assert.equal(resView.hasBars, true);
    assert.deepEqual(resView.bars, ["7.78S1", "8.78S2"]);
    assert.equal(resView.targets.length, 4);
    assert.match(resView.targets[0], /Keep 8\.28/);
    assert.deepEqual(resView.bands, [["B+", "ok"], ["A", "good"], ["A+", "good"], ["Qualified", "quiet"]]);

    // Staged/partial result: SGPA : 0.00 + pending RL course shows provisional note.
    await resultPage.evaluate(() => {
      document.querySelector("#ContentPlaceHolder1_wucResult1_dlResult_div_sticky_0").innerHTML =
        '<span> Semester : </span><span id="ContentPlaceHolder1_wucResult1_dlResult_lblSem_0">2</span><span> SGPA : 0.00 </span>';
      document.querySelector("#ContentPlaceHolder1_wucResult1_dlResult_Repeater1_0_lblGrade_2").textContent = "RL";
    });
    await resultPage.waitForFunction(() => /1 pending/.test(document.querySelector(".cc-res-sem")?.textContent || ""));
    const stagedView = await resultPage.evaluate(() => ({
      cgpaLabel: document.querySelector(".cc-res-cgpa .cc-mk-label")?.textContent || "",
      semText: document.querySelector(".cc-res-sem")?.textContent || "",
      est: document.querySelector(".cc-res-sem .cc-res-est")?.textContent || "",
    }));
    assert.match(stagedView.cgpaLabel, /Provisional CGPA/i);
    assert.match(stagedView.semText, /1 pending/);
    assert.equal(stagedView.est, "est.");

    // Switching Result Type dropdown to Session skips/removes .cc-res.
    await resultPage.evaluate(() => {
      const sel = document.querySelector('select[id$="_ddlResultType"]');
      sel.value = "Session";
      // Trigger mutation observer as UpdatePanel would after switching Result Type.
      document.querySelector('table[id$="_dlResult"]').append(document.createComment("session"));
    });
    await resultPage.waitForFunction(() => !document.querySelector(".cc-res"));
    assert.equal(await resultPage.$(".cc-res"), null, "Session dropdown removes .cc-res");

    // Switch back to Final and verify cuimsTidy:false hides .cc-res.
    await resultPage.evaluate(() => {
      const sel = document.querySelector('select[id$="_ddlResultType"]');
      sel.value = "Final";
      document.querySelector('table[id$="_dlResult"]').append(document.createComment("final"));
    });
    await resultPage.waitForSelector(".cc-res");
    await resultPage.evaluate(() => globalThis.__flip(false));
    assert.equal(await resultPage.$eval(".cc-res", (node) => getComputedStyle(node).display), "none");
    await resultPage.close();
  } finally {
    await browser.close();
  }
});
}
