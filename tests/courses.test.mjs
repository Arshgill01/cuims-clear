// Credits from CUIMS's My Courses and Lecture Plan page: the lecture plan
// reader, the daemon keeping what the page hands over, the GPA calculator
// filling credits from it, and the page's card in real browsers (when
// CHROME_BIN / FIREFOX_BIN are set).
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { memoryStorage } from "./fake-cuims.mjs";
import { lecturePlanPdf } from "./lecture-plan-pdf.mjs";

const FILES = ["attendance-parse.js", "academic-calendar.js", "attendance-model.js", "attendance-view.js", "marks-model.js", "marks-view.js", "gpa-view.js", "attendance-client.js", "attendance-daemon.js", "lecture-plan.js"];
const context = vm.createContext({ URL, URLSearchParams, Headers, AbortSignal, TextEncoder, Intl, Date, Math, JSON, console, setTimeout, DecompressionStream, Blob, Response, Uint8Array });
for (const name of FILES) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const A = context.CuimsAttendance;
const P = context.CuimsLecturePlan;
const plain = (value) => JSON.parse(JSON.stringify(value));

test("a lecture plan gives its code, credits, L-T-P, types and assessment model, and nothing else", async () => {
  const plan = plain(await P.readPlan(lecturePlanPdf()));
  assert.deepEqual(plan, {
    code: "24ABT-101",
    credit: 4,
    ltp: { lecture: 3, tutorial: 1, practical: 0 },
    subjectType: "T",
    courseType: "Major Core",
    category: "Graded (GR)",
    assessment: "Theory Examination (ET)",
    delivery: "Theory (TH)",
    exams: [
      { name: "External Theory", max: 60, weighted: 60 },
      { name: "Assignment/PBL", max: 10, weighted: 10 },
      { name: "Mid-Semester Test-1", max: 20, weighted: 10 },
      { name: "Surprise Test", max: 12, weighted: 4 },
    ],
    reader: P.READER,
  });
  assert.equal(JSON.stringify(plan).includes("Teacher"), false, "no names kept");
  const practical = plain(await P.readPlan(lecturePlanPdf({ code: "24ABP-102", credit: "1.00", ltp: [0, 0, 2], subjectType: "P", exams: [["Continuous Evaluation", 60, 60]] })));
  assert.deepEqual([practical.credit, practical.ltp.practical, practical.subjectType, practical.exams.length], [1, 2, "P", 1]);
});

test("the plan reader: escapes, a TJ array, hex glyphs left out, and anything that is not a plan", async () => {
  const items = plain(P.textItems("BT /F3 8 Tf 10 20 Td (Graded \\(GR\\)) Tj T* ET BT 5 5 Td [(Mid-Se) -10 (mester) -400 (Test)] TJ ET BT 1 1 Td <0041> Tj ET BT /F1 9 Tf 2 0 0 2 30 40 Tm (Octal \\101) Tj ET"));
  assert.deepEqual(items.map((item) => [item.x, item.y, item.text]), [[10, 20, "Graded (GR)"], [5, 5, "Mid-Semester Test"], [30, 40, "Octal A"]]);
  assert.equal(await P.readPlan(new TextEncoder().encode("<html>Whoops</html>")), null);
  assert.equal(await P.readPlan(new Uint8Array(0)), null);
  assert.equal(P.parsePlan([{ page: 0, x: 1, y: 2, size: 8, text: "Credit" }]), null, "a Credit heading with no value");
});

test("the plan reader copies what it is handed: a buffer, a view into one, or another realm's bytes", async () => {
  const pdf = lecturePlanPdf();
  const padded = new Uint8Array(pdf.length + 8);
  padded.set(pdf, 4);
  const foreign = vm.runInNewContext("new Uint8Array(length)", { length: pdf.length });
  foreign.set(pdf);
  for (const bytes of [pdf.buffer.slice(0), padded.subarray(4, 4 + pdf.length), foreign]) assert.equal((await P.readPlan(bytes))?.credit, 4);
});

test("the daemon keeps My Courses' list and each plan, drops last semester's courses, and forgets them with the student", async () => {
  const storage = memoryStorage({ uid: "24BCS00000", attendanceOwner: "24BCS00000" });
  const bg = A.createDaemon({ storage, fetchImpl: async () => new Response("", { status: 503 }), solveCaptcha: async () => "", now: () => 1_000 });
  await bg.ingestCoursesPage([{ code: "24OLD-999", title: "Last semester", type: "Theory" }]);
  await bg.ingestCoursePlan("24OLD-999", { credit: 3 });
  await bg.ingestCoursesPage([
    { code: "24ABT-101", title: "Invented Theory", section: "S", type: "Theory", hasPlan: true },
    { code: "24ABI-205", title: "Invented Summer Training", type: "Practical", hasPlan: false },
    { code: "<script>", title: "bad" },
  ]);
  assert.deepEqual(Object.values(storage.data.attendanceCourseInfo.courses).map((course) => [course.code, course.order]), [["24ABT-101", 0], ["24ABI-205", 1]]);
  await bg.ingestCoursePlan("24ABT-101", { credit: 4, ltp: { lecture: 3, tutorial: 1, practical: 0 }, subjectType: "T", exams: [{ name: "Quiz", max: 4, weighted: 4 }], teacher: "kept out" });
  for (const bad of [{ credit: "x" }, { credit: -1 }, { credit: 99 }, null]) await bg.ingestCoursePlan("24ABP-102", bad);
  const course = storage.data.attendanceCourseInfo.courses["24ABT101"];
  assert.equal(course.title, "Invented Theory");
  assert.equal(course.plan.credit, 4);
  assert.deepEqual(course.plan.exams, [{ name: "Quiz", max: 4, weighted: 4 }]);
  assert.equal(JSON.stringify(course).includes("kept out"), false);
  assert.equal(storage.data.attendanceCourseInfo.courses["24ABP102"], undefined, "no bad credits");
  // The page handing its list over again keeps the plans read.
  await bg.ingestCoursesPage([{ code: "24ABT-101", title: "Invented Theory", type: "Theory" }]);
  assert.equal(storage.data.attendanceCourseInfo.courses["24ABT101"].plan.credit, 4);
  const daemon = readFileSync(new URL("../outputs/cuims-clear-firefox/attendance-daemon.js", import.meta.url), "utf8");
  assert.match(daemon, /const STUDENT_KEYS = \[[^\]]*"attendanceCourseInfo"/);
  assert.match(readFileSync(new URL("../outputs/cuims-clear-firefox/popup.js", import.meta.url), "utf8"), /"attendanceCourseInfo",/);
});

test("the calculator takes credits from the plans for rows with none typed, and points at My Courses for the rest", () => {
  const lists = [[{ code: "24ABT-101", title: "Invented Theory" }, { code: "24ABI-205", title: "Invented Summer Training" }]];
  const html = A.renderGpa(null, null, lists, { credits: { "24ABT101": 4 } });
  assert.match(html, /id="gpa-r0-credits" type="text" class="gpa-num is-from-plan"[^>]*value="4"/);
  assert.match(html, /id="gpa-r1-credits" type="text" class="gpa-num"[^>]*value=""/);
  assert.match(html, /href="https:\/\/students\.cuchd\.in\/frmMyCourse\.aspx"/);
  const typed = A.renderGpa({ edited: true, rows: [{ title: "Invented Theory", code: "24ABT-101", credits: "3", grade: "A" }] }, null, [], { credits: { "24ABT101": 4 } });
  assert.match(typed, /id="gpa-r0-credits" type="text" class="gpa-num"[^>]*value="3"/, "what the student typed wins");
  assert.doesNotMatch(typed, /frmMyCourse/);
  assert.match(A.renderGpa(null, null, [[{ code: "24ABT-101", title: "T" }]], { credits: { "24ABT101": 4 } }), /Credits from each course&#39;s lecture plan|Credits from each course's lecture plan/);
});

test("both builds load the plan reader and the My Courses card on CUIMS, and sync them", () => {
  for (const build of ["firefox", "chrome"]) {
    const manifest = JSON.parse(readFileSync(new URL(`../outputs/cuims-clear-${build}/manifest.json`, import.meta.url), "utf8"));
    const entry = manifest.content_scripts.find((script) => script.js.includes("my-courses.js"));
    assert.ok(entry && entry.js.indexOf("lecture-plan.js") === entry.js.indexOf("my-courses.js") - 1, build);
    assert.deepEqual(entry.matches, ["https://students.cuchd.in/*"]);
  }
  const sync = readFileSync(new URL("../scripts/sync-chrome-build.sh", import.meta.url), "utf8");
  assert.match(sync, /lecture-plan\.js my-courses\.js/);
});

// ---- the page itself ----

const CHROME = process.env.CHROME_BIN;
const browserTest = CHROME && existsSync(CHROME) ? test : test.skip;

browserTest("My Courses: the list goes over at once; Read gets each plan eight seconds apart and stops at a refusal", { timeout: 60_000 }, async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, enableExtensions: true, args: process.getuid?.() === 0 ? ["--no-sandbox"] : [] });
  try {
    const id = await browser.installExtension(path.resolve("outputs/cuims-clear-chrome"));
    const target = await browser.waitForTarget((item) => item.type() === "service_worker" && item.url().startsWith(`chrome-extension://${id}`));
    const worker = await target.worker();
    await worker.evaluate(() => {
      globalThis.fetch = async () => new Response("offline", { status: 503 });
      return chrome.storage.local.set({ uid: "24BCS00000", attendanceOwner: "24BCS00000", rateNudge: { done: true } });
    });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const posts = [];
    const pdf = Buffer.from(lecturePlanPdf());
    const refused = '<html><body><form id="form1"><div id="uims_sidebar"><ul id="menu-content"></ul></div></form></body></html>';
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const url = new URL(request.url());
      try {
        if (url.host === "students.cuchd.in" && url.pathname === "/frmMyCourse.aspx" && request.method() === "POST") {
          const body = new URLSearchParams(request.postData() || "");
          posts.push({ at: Date.now(), target: body.get("__EVENTTARGET"), viewstate: body.get("__VIEWSTATE") });
          if (/ctl02/.test(body.get("__EVENTTARGET"))) await request.respond({ status: 200, contentType: "application/pdf; charset=utf-8", headers: { "content-disposition": "attachment; filename=LecturePlan.pdf" }, body: pdf });
          else await request.respond({ status: 200, contentType: "text/html; charset=utf-8", body: refused });
        } else if (url.host === "students.cuchd.in" && url.pathname === "/frmMyCourse.aspx") {
          await request.respond({ status: 200, contentType: "text/html", body: readFileSync(new URL("./fixtures/cuims/my-courses.html", import.meta.url), "utf8") });
        } else await request.respond({ status: 204, body: "" });
      } catch {}
    });
    await page.goto("https://students.cuchd.in/frmMyCourse.aspx");
    await page.waitForSelector(".cc-mc .cc-dl-go");
    const listed = await worker.evaluate(async () => {
      for (let i = 0; i < 40; i += 1) {
        const { attendanceCourseInfo } = await chrome.storage.local.get("attendanceCourseInfo");
        if (attendanceCourseInfo) return attendanceCourseInfo;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return null;
    });
    assert.deepEqual(Object.values(listed.courses).sort((a, b) => a.order - b.order).map((course) => course.code), ["24ABT-101", "24ABI-205", "24ABP-102"]);
    assert.equal(listed.courses["24ABI205"].hasPlan, false);
    assert.equal(posts.length, 0, "opening the page reads nothing");
    assert.equal(await page.$eval(".cc-mc .cc-dl-go", (node) => node.textContent), "Read 2 lecture plans");
    assert.match(await page.$eval(".cc-mc .cc-dl-none", (node) => node.textContent), /^0 of 2 lecture plans read; 1 course has no plan/);

    await page.click(".cc-mc .cc-dl-go");
    await page.waitForFunction(() => document.querySelector(".cc-mc .cc-dl-status")?.dataset.tone === "bad", { timeout: 20_000 });
    assert.deepEqual(posts.map((post) => [post.target, post.viewstate]), [["ctl00$ContentPlaceHolder1$gvMyCourses$ctl02$btnDownloadLP", "vs-invented"], ["ctl00$ContentPlaceHolder1$gvMyCourses$ctl04$btnDownloadLP", "vs-invented"]]);
    assert.ok(posts[1].at - posts[0].at >= 7_900, `eight seconds apart (${posts[1].at - posts[0].at} ms)`);
    assert.match(await page.$eval(".cc-mc .cc-dl-status", (node) => node.textContent), /stopped/);
    await page.waitForSelector(".cc-mc-credit");
    assert.equal(await page.$eval(".cc-mc-credit", (node) => node.textContent), "4 credits · L3 T1 P0");
    const after = await worker.evaluate(() => chrome.storage.local.get(["attendanceCourseInfo", "tabLimitedAt", "tabPageAt"]));
    assert.equal(after.attendanceCourseInfo.courses["24ABT101"].plan.credit, 4);
    assert.equal(after.attendanceCourseInfo.courses["24ABP102"].plan, undefined);
    assert.ok(after.tabLimitedAt > 0, "the refusal holds the background's pages too");
    assert.ok(after.tabPageAt > 0);
    assert.equal(await page.$eval(".cc-mc .cc-dl-go", (node) => node.textContent), "Read 1 lecture plan", "only what is missing next time");

    // The popup's calculator: the plan's credits, and the link for the rest.
    const popup = await browser.newPage();
    await worker.evaluate(() => chrome.storage.local.set({ popupView: "marks", marksPart: "gpa", password: "" }));
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await popup.waitForSelector("#gpa-r0-credits");
    assert.deepEqual(await popup.$$eval(".gpa-rows .gpa-title", (nodes) => nodes.map((node) => node.value)), ["Invented Theory", "Invented Summer Training", "Invented Lab"]);
    assert.deepEqual(await popup.$$eval("[data-gpa-field=credits][data-gpa-row]", (nodes) => nodes.map((node) => [node.value, node.classList.contains("is-from-plan")])), [["4", true], ["", false], ["", false]]);
    assert.ok(await popup.$('a[href="https://students.cuchd.in/frmMyCourse.aspx"]'));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// Firefox runs the card in a content-script sandbox: there a buffer a
// Response builds belongs to the page, and slicing it was refused, so every
// plan failed to read while the card blamed CUIMS. (Firefox's BiDi can't show
// a POST's body, so the posts are told apart by order.)
const FIREFOX = process.env.FIREFOX_BIN;
(FIREFOX && existsSync(FIREFOX) ? test : test.skip)("Firefox: the card reads a lecture plan in the content-script sandbox, and names a PDF it can't read", { timeout: 60_000 }, async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const browser = await puppeteer.launch({ browser: "firefox", executablePath: FIREFOX, headless: true, enableExtensions: true });
  try {
    const page = (await browser.pages())[0] || (await browser.newPage());
    await browser.installExtension(path.resolve("outputs/cuims-clear-firefox"));
    await new Promise((resolve) => setTimeout(resolve, 800));
    const posts = [];
    const answers = [Buffer.from(lecturePlanPdf()), Buffer.from("%PDF-1.3\r\nnot a lecture plan\r\n%%EOF\r\n", "latin1")];
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const url = new URL(request.url());
      try {
        if (url.host === "students.cuchd.in" && url.pathname === "/frmMyCourse.aspx" && request.method() === "POST") {
          posts.push(Date.now());
          await request.respond({ status: 200, contentType: "application/pdf", headers: { "content-disposition": "attachment; filename=LecturePlan.pdf" }, body: answers[posts.length - 1] });
        } else if (url.host === "students.cuchd.in" && url.pathname === "/frmMyCourse.aspx") {
          await request.respond({ status: 200, contentType: "text/html", body: readFileSync(new URL("./fixtures/cuims/my-courses.html", import.meta.url), "utf8") });
        } else await request.respond({ status: 204, body: "" });
      } catch {}
    });
    await page.goto("https://students.cuchd.in/frmMyCourse.aspx");
    await page.waitForSelector(".cc-mc .cc-dl-go", { timeout: 15_000 });
    assert.equal(await page.$eval(".cc-mc .cc-dl-go", (node) => node.textContent), "Read 2 lecture plans");
    await page.$eval(".cc-mc .cc-dl-go", (button) => button.click());
    await page.waitForFunction(() => document.querySelector(".cc-mc .cc-dl-status")?.dataset.tone, { timeout: 25_000 });
    const after = await page.evaluate(() => ({ tone: document.querySelector(".cc-mc .cc-dl-status").dataset.tone, status: document.querySelector(".cc-mc .cc-dl-status").textContent, chips: [...document.querySelectorAll(".cc-mc-credit")].map((node) => node.textContent), button: document.querySelector(".cc-mc .cc-dl-go").textContent }));
    assert.equal(posts.length, 2);
    assert.ok(posts[1] - posts[0] >= 7_900, `eight seconds apart (${posts[1] - posts[0]} ms)`);
    assert.deepEqual(after.chips, ["4 credits · L3 T1 P0"]);
    assert.equal(after.tone, "bad");
    assert.equal(after.status, "CUIMS sent every plan, but CUIMS Clear couldn't read Invented Lab. Type its credits in the calculator.");
    assert.equal(after.button, "Read 1 lecture plan");
  } finally {
    await browser.close();
  }
});
