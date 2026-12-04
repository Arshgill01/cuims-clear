// The Medical Leave card: its planner here, the page in real browsers when
// CHROME_BIN / FIREFOX_BIN are set.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import path from "node:path";
import { readFileSync, existsSync, mkdirSync } from "node:fs";

const context = vm.createContext({ Intl, Date, Math, JSON });
for (const name of ["attendance-parse.js", "academic-calendar.js", "attendance-model.js", "medical-leave.js"]) vm.runInContext(readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8"), context, { filename: name });
const ML = context.CuimsMedicalLeave;
const plain = (value) => JSON.parse(JSON.stringify(value));
const titles = { "24CST302": "Computer Networks", "24SMT341": "Probability and Statistics" };

test("runs of whole days absent, joined across a weekend, split by a day attended", () => {
  const history = {
    "24CST302": { marks: [["2026-10-23", 570, "a"], ["2026-10-26", 570, "a"], ["2026-10-27", 570, "p"], ["2026-10-28", 570, "a"], ["2026-10-29", 570, "a"]] },
    "24SMT341": { marks: [["2026-10-23", 630, "a"], ["2026-10-26", 630, "a"], ["2026-10-28", 630, "p"], ["2026-10-29", 630, "a"]] },
  };
  const runs = plain(ML.absenceRuns({ history, todayKey: "2026-10-30", titles }));
  assert.deepEqual(runs.map((run) => [run.from, run.to, run.days, run.absent]), [
    ["2026-10-29", "2026-10-29", 1, 2],
    ["2026-10-23", "2026-10-26", 4, 4],
  ], "Fri and Mon join over the weekend; the 27th was attended; the 28th had a class attended");
  assert.deepEqual(runs[1].bySubject, [{ code: "24CST302", title: "Computer Networks", count: 2 }, { code: "24SMT341", title: "Probability and Statistics", count: 2 }]);
});

test("days already on leave (pending or approved), older than 30 days, or after today are left out; a refused leave is not cover", () => {
  const history = { "24CST302": { marks: [["2026-09-01", 570, "a"], ["2026-10-20", 570, "a"], ["2026-10-21", 570, "a"], ["2026-10-22", 570, "a"], ["2026-10-31", 570, "a"]] } };
  const apps = [
    { kind: "ml", days: ["2026-10-20"], timings: [], state: "approved" },
    { kind: "dl", days: ["2026-10-21"], timings: [], state: "pending" },
    { kind: "ml", days: ["2026-10-22"], timings: [], state: "rejected" },
    { kind: "dl", days: ["2026-10-22"], timings: ["09:30 - 10:20 AM"], state: "approved" },
  ];
  const runs = plain(ML.absenceRuns({ history, apps, todayKey: "2026-10-30", titles }));
  assert.deepEqual(runs.map((run) => [run.from, run.to]), [["2026-10-22", "2026-10-22"]], "a lecture-based leave does not cover the whole day");
});

test("what approval does to the overall figure, and the date as CUIMS's picker writes it", () => {
  const effect = ML.ifApproved({ subjects: [{ attended: 80, delivered: 100 }, { attended: 20, delivered: 30 }] }, 6);
  assert.equal(Math.round(effect.before * 10) / 10, 76.9);
  assert.equal(Math.round(effect.after * 10) / 10, 80.6);
  assert.equal(ML.pickerDate("2026-10-29"), "10/29/2026");
  assert.equal(ML.ifApproved({ subjects: [] }, 2), null);
});

const CHROME = process.env.CHROME_BIN;
const FIREFOX = process.env.FIREFOX_BIN;
const ORIGIN = "https://students.cuchd.in";
const campus = (offset = 0) => new Date(Date.now() + offset * 86400000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const cuimsDate = (key) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${key}T00:00:00Z`));
// A filed leave six to five days back (on the page only), whole days absent
// four and three days back, and one day attended between.
function scenario() {
  const page = readFileSync(new URL("./fixtures/cuims/medical-leave.html", import.meta.url), "utf8").replace(/\{\{ML_FROM\}\}/g, cuimsDate(campus(-6))).replace(/\{\{ML_TO\}\}/g, cuimsDate(campus(-5)));
  const history = { "24CST302": { at: Date.now(), marks: [[campus(-6), 570, "a"], [campus(-5), 570, "a"], [campus(-4), 570, "a"], [campus(-3), 570, "a"], [campus(-2), 570, "p"]] } };
  const snapshot = { subjects: [{ code: "24CST-302", title: "Computer Networks", attended: 30, delivered: 40 }] };
  return { page, storage: { attendanceHistory: { v: 1, subjects: history }, attendanceSnapshot: snapshot, attendanceLeaves: null, cuimsTidy: true } };
}

async function serve(page, html) {
  await page.setRequestInterception(true);
  page.on("request", async (request) => {
    const url = new URL(request.url());
    try {
      if (url.origin === ORIGIN && url.pathname === "/frmStudentMedicalLeaveApply.aspx") await request.respond({ status: 200, contentType: "text/html", body: html });
      else await request.respond({ status: 204, body: "" });
    } catch {}
  });
}

async function checkCard(page) {
  await page.waitForSelector(".cc-ml .cc-dl-day.is-on", { timeout: 15_000 });
  const before = await page.evaluate(() => ({ chips: [...document.querySelectorAll(".cc-ml .cc-dl-day")].map((chip) => chip.textContent), lede: [...document.querySelectorAll(".cc-ml .cc-dl-lede")].map((node) => node.textContent).join(" "), beforeForm: Boolean(document.querySelector(".cc-ml + #tdForm")) }));
  assert.equal(before.chips.length, 1, "the run already filed on the page is not offered again");
  assert.match(before.chips[0], /2 days · 2 classes$/);
  assert.match(before.lede, /If approved, overall 75\.0% → 78\.9%/);
  assert.equal(before.beforeForm, true);
  // The card redraws on storage changes: click whichever button is there now.
  await page.$eval(".cc-ml .cc-dl-go", (button) => button.click());
  const after = await page.evaluate(() => ({ from: document.getElementById("txtFromDate").value, to: document.getElementById("txtToDate").value, status: document.querySelector(".cc-ml .cc-dl-status").textContent, focused: document.activeElement?.id, proceeded: window.__proceeded }));
  const picker = (key) => `${key.slice(5, 7)}/${key.slice(8, 10)}/${key.slice(0, 4)}`;
  assert.equal(after.from, picker(campus(-4)));
  assert.equal(after.to, picker(campus(-3)));
  assert.match(after.status, /filled\. Check them, press Proceed/);
  assert.equal(after.focused, "BtnVerifyML", "Proceed is the student's to press");
  assert.equal(after.proceeded, 0, "nothing pressed for them");
}

(CHROME && existsSync(CHROME) ? test : test.skip)("Chrome: the Medical Leave card offers the unfiled run, fills From and To, and leaves Proceed to the student", async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, enableExtensions: true, args: process.getuid?.() === 0 ? ["--no-sandbox"] : [] });
  try {
    const id = await browser.installExtension(path.resolve("outputs/cuims-clear-chrome"));
    const target = await browser.waitForTarget((item) => item.type() === "service_worker" && item.url().startsWith(`chrome-extension://${id}`));
    const worker = await target.worker();
    await worker.evaluate(() => (globalThis.fetch = async () => new Response("offline", { status: 503 })));
    const { page: html, storage } = scenario();
    await worker.evaluate((values) => chrome.storage.local.set(values), storage);
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await serve(page, html);
    await page.setViewport({ width: 1100, height: 900 });
    await page.goto(`${ORIGIN}/frmStudentMedicalLeaveApply.aspx`);
    await checkCard(page);
    const shots = new URL("../work/e2e/results/medical-leave/", import.meta.url);
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: new URL("card.png", shots).pathname, fullPage: true });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

(FIREFOX && existsSync(FIREFOX) ? test : test.skip)("Firefox: the Medical Leave card runs in the content-script sandbox too", async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const browser = await puppeteer.launch({ browser: "firefox", executablePath: FIREFOX, headless: true, enableExtensions: true });
  try {
    const page = (await browser.pages())[0] || (await browser.newPage());
    await browser.installExtension(path.resolve("outputs/cuims-clear-firefox"));
    await new Promise((resolve) => setTimeout(resolve, 800));
    await serve(page, scenario().page);
    await page.goto(`${ORIGIN}/frmStudentMedicalLeaveApply.aspx`);
    await page.waitForSelector(".cc-ml", { timeout: 15_000 });
    // A fresh profile has no class record yet: the card says so, above the form.
    assert.match(await page.$eval(".cc-ml .cc-dl-none", (node) => node.textContent), /No class record yet/);
    assert.equal(await page.evaluate(() => Boolean(document.querySelector(".cc-ml + #tdForm"))), true);
  } finally {
    await browser.close();
  }
});
