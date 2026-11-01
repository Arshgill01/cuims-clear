// Screenshots popup tabs of the unpacked Chrome build with seeded storage,
// for reviewing the next-batch features. CUIMS and LMS resolve to localhost,
// so nothing reaches the portal. Writes to work/e2e/results/next/.
//   node work/e2e/next-popup-shots.mjs [tab ...]     (default: attendance)
import puppeteer from "puppeteer-core";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const pkg = path.resolve("outputs/cuims-clear-chrome");
const out = path.resolve("work/e2e/results/next");
mkdirSync(out, { recursive: true });
const tabs = process.argv.slice(2).length ? process.argv.slice(2) : ["attendance"];
const width = Number(process.env.WIDTH || 368);
const theme = process.env.THEME || "";

const now = Date.now();
const DAY = 86_400_000;
const campus = (offsetDays = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(now + offsetDays * DAY));
const today = campus(0);
const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(new Date(now)).slice(0, 3).toLowerCase();

const subjects = [
  { code: "24CST-302", title: "Computer Networks", attended: 32, delivered: 39, leave: { vdl: 2, idl: 0, adl: 0, ml: 0 } },
  { code: "24CSP-305", title: "Competitive Coding-II", attended: 26, delivered: 32, leave: { vdl: 0, idl: 0, adl: 0, ml: 0 } },
  { code: "24SMT-341", title: "Probability and Statistics", attended: 30, delivered: 42, leave: { vdl: 1, idl: 0, adl: 0, ml: 0 } },
  { code: "24TDT-312", title: "Aptitude-III", attended: 16, delivered: 16, leave: { vdl: 0, idl: 0, adl: 0, ml: 0 } },
];
const slots = [
  { weekday, start: 13 * 60, end: 13 * 60 + 50, shortCode: "24CST-302", title: "Computer Networks", kind: "L", room: "1-3-C" },
  { weekday, start: 15 * 60, end: 15 * 60 + 50, shortCode: "24SMT-341", title: "Probability and Statistics", kind: "L", room: "2-1-A" },
];

const seed = {
  rateNudge: { done: true },
  founding: { founder: false },
  updateInfo: { latest: "", checkedAt: now },
  attendanceLastAttemptAt: now,
  attendanceOwner: "24BCS00000",
  uid: "24BCS00000",
  attendanceSnapshot: { fetchedAt: new Date(now - 60_000).toISOString(), marksDay: today, slots, exams: [], subjects, leaves: null },
  attendanceLeaves: {
    v: 2,
    apps: {
      dl: [{ id: "881", kind: "dl", dlType: "vdl", days: [campus(-6)], timings: ["09:30 - 10:20 AM"], state: "approved" }],
      ml: [{ id: `ml|${campus(-20)}|${campus(-18)}`, kind: "ml", days: [campus(-20), campus(-19), campus(-18)], timings: [], state: "approved" }],
    },
    pending: {},
    dlAt: now - 3 * DAY,
    mlAt: now - 3 * DAY,
    checkedAt: now - 3 * DAY,
  },
  attendanceHistory: {
    v: 1,
    subjects: {
      "24CST302": { attended: 32, delivered: 39, at: now - DAY, marks: [[campus(-6), 570, "a"], [campus(-6), 630, "p"], [campus(-3), 780, "p"], [campus(-3), 780, "a"]] },
      "24SMT341": { attended: 30, delivered: 42, at: now - DAY, marks: [[campus(-19), 570, "a"], [campus(-19), 630, "a"], ["2026-10-20", 900, "a"]] },
    },
  },
  seenBaseline: {
    v: 1,
    at: now - 2 * DAY,
    owner: "24BCS00000",
    subjects: { "24CST302": [30, 36], "24CSP305": [26, 32], "24SMT341": [29, 40], "24TDT312": [16, 16] },
    leaves: { 881: "pending", [`ml|${campus(-20)}|${campus(-18)}`]: "approved" },
    marks: { "24CST302": { "MST-1|20": 14 } },
  },
  attendanceExamMarks: {
    current: "26271",
    savedAt: now - 3600_000,
    sessions: { 26271: { label: "CurrentSession-26271", savedAt: now - 3600_000, subjects: [{ title: "Computer Networks", code: "24CST-302", grade: "", items: [{ name: "MST-1", max: 20, got: 14, absent: false }, { name: "MST-2", max: 20, got: 17, absent: false }, { name: "Assignment", max: 10, got: 9, absent: false }] }] } },
  },
  ...(process.env.SHAPES ? { cuimsPageShapes: { timetable: { okAt: now - 9 * DAY, badAt: now - 3600_000, fingerprint: { kind: "timetable", path: "/frmMyTimeTable.aspx", ids: ["grdNew"] } } } } : {}),
  ...(theme ? { theme } : {}),
  ...(process.env.SEED ? JSON.parse(process.env.SEED) : {}),
};

const profile = mkdtempSync(path.join(tmpdir(), "cc-shots-"));
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  pipe: true,
  enableExtensions: true,
  userDataDir: profile,
  args: ["--host-resolver-rules=MAP students.cuchd.in 127.0.0.1, MAP lms.cuchd.in 127.0.0.1"],
});
try {
  const id = await browser.installExtension(pkg);
  const page = await browser.newPage();
  // UA=android: Firefox for Android's popup, a whole phone-sized tab.
  if (process.env.UA === "android") await page.setUserAgent("Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0");
  await page.setViewport({ width, height: Number(process.env.HEIGHT || 600), deviceScaleFactor: 2 });
  await page.goto(`chrome-extension://${id}/popup.html`);
  await page.evaluate((values) => new Promise((resolve) => chrome.storage.local.clear(() => chrome.storage.local.set(values, resolve))), seed);
  await new Promise((resolve) => setTimeout(resolve, 500));
  console.log("toolbar:", await page.evaluate(async () => ({ badge: await chrome.action.getBadgeText({}), title: await chrome.action.getTitle({}) })));
  for (const tab of tabs) {
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.click(`#tab-${tab}`);
    await new Promise((resolve) => setTimeout(resolve, 900));
    if (process.env.OPEN) await page.$$eval(process.env.OPEN, (nodes) => nodes.forEach((node) => node.setAttribute("open", "")));
    // The popup scrolls inside its pane; unrolled, the whole tab is in one shot.
    if (!process.env.FIXED) await page.addStyleTag({ content: "html,body,.app,.pane,.views{height:auto!important;max-height:none!important;min-height:0!important;overflow:visible!important}" });
    const errors = await page.evaluate(() => window.__errors || []);
    const file = path.join(out, `${tab}${theme ? `-${theme}` : ""}${process.env.TAG ? `-${process.env.TAG}` : ""}.png`);
    const height = await page.evaluate(() => Math.max(document.querySelector(".views")?.scrollHeight + 200 || 0, document.body.scrollHeight));
    await page.setViewport({ width, height: Math.min(4000, height), deviceScaleFactor: 2 });
    await page.screenshot({ path: file, fullPage: true });
    await page.setViewport({ width, height: 600, deviceScaleFactor: 2 });
    console.log("saved", path.relative(process.cwd(), file), errors.length ? errors : "");
  }
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
