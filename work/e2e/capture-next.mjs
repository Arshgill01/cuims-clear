// One-off: signs in with .env's login in a disposable Chrome profile and
// saves the pages the next batch of features is built against: the CUIMS
// menu (link text and paths only), Medical Leave, the result page(s), the
// Date Sheet, and the LMS's upcoming deadlines (page and calendar AJAX).
// Read-only: no form is submitted. CUIMS pages are at least eight seconds
// apart; a refusal stops the CUIMS part. Raw HTML holds personal data: keep
// OUT outside the repository and delete it once fixtures are sanitized.
//   OUT=/tmp/somewhere ENV_FILE=../cuims-clear/.env node work/e2e/capture-next.mjs
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launchBrowser } from "./browser-launch.mjs";

process.loadEnvFile(path.resolve(process.env.ENV_FILE || ".env"));
assert.ok(process.env.CUIMS_UID && process.env.CUIMS_PASSWORD, "CUIMS_UID and CUIMS_PASSWORD in .env");
const out = process.env.OUT;
assert.ok(out, "OUT=<dir outside the repo>");
mkdirSync(out, { recursive: true });
chmodSync(out, 0o700);
const pkg = path.resolve("outputs/cuims-clear-chrome");
const temp = mkdtempSync(path.join(tmpdir(), "cc-capture-"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const save = (name, body) => {
  writeFileSync(path.join(out, name), body, { mode: 0o600 });
  console.log("saved", name, body.length);
};
const refused = (html) => /Whoops|Error\.aspx|frmErrorPage/i.test(html) || !/menu-content/.test(html);
const GAP = 9_000;

const browser = await launchBrowser("chrome", { profileDir: path.join(temp, "profile") });
try {
  const id = await browser.installExtension(pkg);
  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.evaluate((uid, password) => new Promise((resolve) => chrome.storage.local.set({ uid, password, cuimsTidy: false, rateNudge: { done: true }, autoAdvanceUid: true, autoSolveCaptcha: true, autoSubmitLogin: true }, resolve)), process.env.CUIMS_UID, process.env.CUIMS_PASSWORD);
  await popup.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "cuims-clear:open-cuims", tabId: 0 }, resolve)));
  const target = await browser.waitForTarget((t) => /students\.cuchd\.in/.test(t.url()), { timeout: 30_000 });
  const tab = await target.page();
  await tab.waitForFunction(() => /studenthome\.aspx/i.test(location.pathname), { timeout: 120_000, polling: 1000 });
  console.log("signed in");
  await wait(3_000);

  if (process.env.ONLY !== "lms") {
  const menu = await tab.evaluate(() =>
    [...document.querySelectorAll("#menu-content a")].map((a) => ({ text: a.textContent.replace(/\s+/g, " ").trim(), path: (() => { try { const u = new URL(a.href); return u.origin === location.origin ? u.pathname : u.origin + u.pathname; } catch { return a.getAttribute("href") || ""; } })() })),
  );
  save("menu.json", JSON.stringify(menu, null, 1));
  await wait(GAP);

  const pages = [["ml.html", "/frmStudentMedicalLeaveApply.aspx"], ["datesheet.html", "/frmStudentDatesheet.aspx"]];
  const resultLinks = menu.filter((entry) => /result|grade|cgpa|sgpa|transcript|scorecard/i.test(entry.text) && entry.path.startsWith("/"));
  save("result-links.json", JSON.stringify(resultLinks, null, 1));
  resultLinks.slice(0, 1).forEach((entry, index) => pages.push([`result-${index}.html`, entry.path]));

  for (const [name, page] of pages) {
    const response = await tab.goto(`https://students.cuchd.in${page}`, { waitUntil: "load", timeout: 45_000 });
    const html = await response.text();
    save(name, html);
    await wait(2_500);
    save(name.replace(".html", "-dom.html"), await tab.content());
    if (refused(html)) throw new Error(`stop: ${page} refused`);
    await wait(GAP);
  }
  } else await wait(GAP);

  // LMS through CUIMS's own SSO, then the deadlines.
  await popup.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "cuims-clear:launch-lms", tabId: 0 }, resolve)));
  const lmsTarget = await browser.waitForTarget((t) => /lms\.cuchd\.in/.test(t.url()), { timeout: 60_000 });
  const lms = await lmsTarget.page();
  await lms.waitForFunction(() => /lms\.cuchd\.in/.test(location.host) && !/login/.test(location.pathname) && document.readyState === "complete", { timeout: 90_000, polling: 1000 });
  console.log("lms at", new URL(lms.url()).pathname);
  await wait(4_000);
  const upcoming = await lms.goto("https://lms.cuchd.in/calendar/view.php?view=upcoming", { waitUntil: "load", timeout: 45_000 });
  save("lms-upcoming.html", await upcoming.text());
  await wait(2_000);
  save("lms-upcoming-dom.html", await lms.content());
  await wait(4_000);
  const ajax = await lms.evaluate(async () => {
    const sesskey = window.M?.cfg?.sesskey;
    if (!sesskey) return { error: "no sesskey" };
    const from = Math.floor(Date.now() / 1000) - 14 * 86400;
    const body = [{ index: 0, methodname: "core_calendar_get_action_events_by_timesort", args: { limitnum: 50, timesortfrom: from, limittononsuspendedevents: true } }];
    const response = await fetch(`/lib/ajax/service.php?sesskey=${sesskey}&info=core_calendar_get_action_events_by_timesort`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.text() };
  });
  save("lms-action-events.json", JSON.stringify(ajax, null, 1));
  await wait(4_000);
  const dashboard = await lms.goto("https://lms.cuchd.in/my/", { waitUntil: "load", timeout: 45_000 });
  save("lms-my.html", await dashboard.text());
} catch (error) {
  console.log("stopped:", error.message);
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
