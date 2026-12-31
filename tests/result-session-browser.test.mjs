// The packaged extension in real Chrome and Firefox against a fake CUIMS: the
// background reads Final, then the Session view, and an open Session page is
// handed over. Runs when CHROME_BIN / FIREFOX_BIN are set; no live request.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launchBrowser } from "../work/e2e/browser-launch.mjs";

const PORTAL = "https://students.cuchd.in";
const BRIDGE = "https://lms.cuchd.in/";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const FINAL = read("./fixtures/cuims/result.html");
// The fixture's newest session, renamed to the one due on the day this runs.
const today = new Date();
const month = today.getMonth() + 1;
const due = month === 12 ? `Dec-${today.getFullYear()}` : month >= 5 ? `May-${today.getFullYear()}` : `Dec-${today.getFullYear() - 1}`;
const SHOWN = read("./fixtures/cuims/result-session.html").replaceAll(`>${due}<`, ">Old<").replace(/(value="26271">)[^<]*/, `$1${due}`);
const LISTS = SHOWN.replace(/<div id="ContentPlaceHolder1_wucResult1_dvResult"[\s\S]*<\/form>/, "</form>");

// A disposable copy of the package: the fake CUIMS answers the background's
// fetch, and a page can ask the background for a read or what is stored.
function instrument(build, dir) {
  cpSync(path.resolve(`outputs/cuims-clear-${build}`), dir, { recursive: true });
  const file = path.join(dir, "attendance-bg.js");
  const source = readFileSync(file, "utf8");
  const exposed = source.replace("const attendance = CuimsAttendance.createDaemon(", "const attendance = globalThis.__attendance = CuimsAttendance.createDaemon(");
  assert.notEqual(exposed, source);
  writeFileSync(file, `
${read("./fake-cuims.mjs").replace(/^export /gm, "")}
const __posts = [];
const __server = fakeCuims({ signedIn: true, pages: { "/result.aspx": (fields) => {
  if (!fields) return ${JSON.stringify(FINAL)};
  __posts.push([...fields.entries()].filter(([key]) => /ddl|btn|EVENTTARGET/.test(key)));
  return [...fields.keys()].some((key) => /btnShowResult$/.test(key)) ? ${JSON.stringify(SHOWN)} : ${JSON.stringify(LISTS)};
} } });
globalThis.fetch = async (target, options = {}) => {
  if (!String(target).startsWith("${PORTAL}")) return new Response("offline", { status: 503 });
  const served = await __server.fetchImpl(target, options);
  const response = new Response(await served.text(), { status: served.status });
  Object.defineProperty(response, "url", { value: served.url });
  return response;
};
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "cc-test") return;
  (async () => {
    if (message.set) await chrome.storage.local.set(message.set);
    if (message.refresh) await __attendance.refresh("manual");
    reply({ posts: __posts, ...(await chrome.storage.local.get(["attendanceResult", "cuimsJournal"])) });
  })();
  return true;
});
${exposed}`);
  writeFileSync(path.join(dir, "test-bridge.js"), `
document.addEventListener("cc-test", (event) => chrome.runtime.sendMessage(JSON.parse(event.detail), (answer) => document.documentElement.setAttribute("data-cc-answer", JSON.stringify(answer || {}))));
document.documentElement.setAttribute("data-cc-bridge", "1");`);
  const manifestFile = path.join(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  manifest.content_scripts.push({ matches: [`${PORTAL}/*`, `${BRIDGE}*`], js: ["test-bridge.js"], run_at: "document_start" });
  writeFileSync(manifestFile, JSON.stringify(manifest));
}

for (const [build, binary] of [["chrome", process.env.CHROME_BIN], ["firefox", process.env.FIREFOX_BIN]]) {
  const browserTest = binary && existsSync(binary) ? test : test.skip;
  browserTest(`${build}: a new semester comes from the Session view, by a background read and from an open page`, { timeout: 90_000 }, async () => {
    const temp = mkdtempSync(path.join(tmpdir(), "cc-session-"));
    instrument(build, path.join(temp, "extension"));
    const browser = await launchBrowser(build, { profileDir: path.join(temp, "profile") });
    try {
      const page = (await browser.pages())[0] || (await browser.newPage());
      await browser.installExtension(path.join(temp, "extension"));
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        const url = new URL(request.url());
        const body = url.origin === PORTAL && url.pathname === "/result.aspx" ? SHOWN : url.href === BRIDGE ? "<!doctype html><p>bridge</p>" : "";
        request.respond(body ? { status: 200, contentType: "text/html", body } : { status: 204, body: "" }).catch(() => {});
      });
      const ask = async (message) => {
        await page.waitForSelector("html[data-cc-bridge]");
        await page.evaluate((detail) => {
          document.documentElement.removeAttribute("data-cc-answer");
          document.dispatchEvent(new CustomEvent("cc-test", { detail }));
        }, JSON.stringify({ type: "cc-test", ...message }));
        await page.waitForSelector("html[data-cc-answer]", { timeout: 40_000 });
        return JSON.parse(await page.evaluate(() => document.documentElement.getAttribute("data-cc-answer")));
      };
      const sems = (stored) => stored.attendanceResult?.semesters.map((sem) => [sem.sem, sem.courses.length, Boolean(sem.session)]);

      await page.goto(BRIDGE);
      const now = Date.now();
      const slots = [{ weekday: "mon", start: 580, end: 620, shortCode: "24CST-302", title: "Computer Networks", kind: "L", room: "" }];
      const first = await ask({
        refresh: true,
        set: {
          uid: "24BCS00000",
          attendanceOwner: "24BCS00000",
          resultWantedAt: now - 1000,
          attendanceTimetable: { slots, savedAt: now, session: "25262" },
          attendanceMeta: { reportId: "RID+/=", sessionId: "25262", at: now },
          attendanceLeaves: { v: 2, apps: { dl: [], ml: [] }, pending: {}, dlAt: now, mlAt: now, checkedAt: now },
        },
      });
      assert.deepEqual(sems(first), [[1, 3, false], [2, 4, false], [3, 3, true]]);
      assert.deepEqual(first.attendanceResult.semesters[2].courses[0], { code: "24CSH-201", title: "Operating Systems", credits: 4, grade: "A" });
      assert.equal(first.posts.length, 2);
      assert.ok(first.posts[1].some(([key, value]) => /ddlSession$/.test(key) && value === "26271"));
      const loads = first.cuimsJournal.filter((entry) => entry.path === "/result.aspx").map((entry) => entry.at);
      assert.equal(loads.length, 3);
      assert.ok(loads[1] - loads[0] >= 5900 && loads[2] - loads[1] >= 5900, "pages six seconds apart");

      // Back to Final only, then the student opens the Session view.
      const { semesters, session, ...rest } = first.attendanceResult;
      await ask({ set: { attendanceResult: { ...rest, semesters: semesters.slice(0, 2) } } });
      await page.goto(`${PORTAL}/result.aspx`);
      let stored = {};
      for (let i = 0; i < 40 && sems(stored)?.length !== 3; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        stored = await ask({});
      }
      assert.deepEqual(sems(stored), [[1, 3, false], [2, 4, false], [3, 3, true]]);
      assert.equal(stored.attendanceResult.cgpa, 8.28);
      assert.equal(stored.posts.length, 2, "no request for it");
      assert.doesNotMatch(JSON.stringify(stored.attendanceResult), /TEST STUDENT|24BCS00000/);
    } finally {
      await browser.close();
      rmSync(temp, { recursive: true, force: true });
    }
  });
}
