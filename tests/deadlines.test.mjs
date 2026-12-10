import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8");
const fixture = (name) => readFileSync(new URL(`./fixtures/lms/${name}`, import.meta.url), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));
const context = vm.createContext({ Intl, Date, Math, JSON, URL, TextEncoder, encodeURIComponent });
for (const name of ["attendance-model.js", "attendance-view.js", "calendar-export.js", "deadlines-model.js", "deadlines-view.js"]) vm.runInContext(read(name), context, { filename: name });
const D = context.CuimsDeadlines;
const C = context.CuimsCalendarExport;
// Mon 2 Nov 2026, 12:00 IST: the fixture's clock.
const NOON = Date.UTC(2026, 10, 2, 6, 30);
const events = () => D.normalize(JSON.parse(fixture("action-events.json")));

test("Moodle's Timeline answer becomes plain deadlines: soonest first, one per activity, course named, links kept on the LMS", () => {
  const list = plain(events());
  assert.deepEqual(list.map((event) => event.name), ["Assignment 1", "QUIZ-Unit 2", "Lab Worksheet 5", "Quiz - 3.2", "Assignment (UNIT-3)"]);
  const quiz = list[1];
  assert.equal(quiz.copies, 2, "listed twice for two groups at one time: one deadline");
  assert.deepEqual([quiz.kind, quiz.verb, quiz.code, quiz.course], ["Quiz", "closes", "24SMT-341", "Probability and Statistics"]);
  assert.equal(quiz.url, "https://lms.cuchd.in/mod/quiz/view.php?id=9002");
  assert.equal(list[3].course, "Aptitude-III");
  assert.equal(list[4].url, "https://lms.cuchd.in/mod/assign/view.php?id=9006", "a link off the LMS falls back to the activity's own");
  assert.equal(D.normalize([{ error: true, exception: { errorcode: "invalidsesskey" } }]), null);
  assert.equal(D.normalize("<html>"), null);
});

test("grouped by campus day: Overdue, Today, Tomorrow, This week, Later", () => {
  const groups = plain(D.group(events(), NOON));
  assert.deepEqual(groups.map((group) => [group.id, group.items.map((event) => event.name)]), [
    ["overdue", ["Assignment 1"]],
    ["today", ["QUIZ-Unit 2"]],
    ["tomorrow", ["Lab Worksheet 5"]],
    ["week", ["Quiz - 3.2"]],
    ["later", ["Assignment (UNIT-3)"]],
  ]);
  assert.equal(D.relative(NOON + 7 * 3600_000, NOON), "in 7 h");
  assert.equal(D.relative(NOON - 30 * 3600_000, NOON), "30 h ago");
  assert.equal(D.relative(NOON + 4 * 86400_000, NOON), "in 4 days");
});

test("the session key comes from the page's M.cfg or its logout link", () => {
  assert.equal(D.sesskeyOf(fixture("my.html")), "Ab3dE5fG7h");
  assert.equal(D.sesskeyOf('<a href="/login/logout.php?sesskey=Zz9yX8wV7u">Log out</a>'), "Zz9yX8wV7u");
  assert.equal(D.sesskeyOf(readFileSync(new URL("./fixtures/lms/login.html", import.meta.url), "utf8")), "");
  assert.match(D.serviceUrl("Ab3dE5fG7h"), /^https:\/\/lms\.cuchd\.in\/lib\/ajax\/service\.php\?sesskey=Ab3dE5fG7h&info=core_calendar_get_action_events_by_timesort$/);
  const body = JSON.parse(D.serviceBody(NOON));
  assert.equal(body[0].args.timesortfrom, Math.floor(NOON / 1000) - 14 * 86400);
});

test("the Due tab: groups, escaped names, an .ics of what is still ahead, and a signed-out note", () => {
  const list = events();
  list[0].name = "<b>Assignment 1</b>";
  const html = D.render({ state: "ok", events: list, savedAt: NOON - 5 * 60_000 }, { now: new Date(NOON) });
  for (const label of ["Overdue", "Today", "Tomorrow", "This week", "Later"]) assert.match(html, new RegExp(`aria-label="${label}"`));
  assert.match(html, /&lt;b&gt;Assignment 1/);
  assert.match(html, /Read 5 min ago from the LMS/);
  assert.match(html, /Add 4 to calendar \(\.ics\)/);
  assert.match(D.render({ state: "signed-out", events: list }, { now: new Date(NOON) }), /The LMS session has ended/);
  assert.match(D.render(null), /Read deadlines/);
  assert.match(D.render({ state: "ok", events: [] }, { now: new Date(NOON) }), /Nothing due on the LMS right now/);
});

test("deadlines as a calendar file: only what is ahead, reminded a day and two hours before", () => {
  const file = C.deadlinesIcs(events(), new Date(NOON));
  assert.equal(file.count, 4);
  assert.match(file.text, /SUMMARY:QUIZ-Unit 2 closes · Probability and Statistics/);
  assert.match(file.text, /DTSTART:20261102T133000Z/);
  assert.equal(file.text.match(/TRIGGER:-P1D/g).length, 4);
  assert.equal(file.text.match(/TRIGGER:-PT2H/g).length, 4);
  assert.equal(C.deadlinesIcs([], new Date(NOON)), null);
});

// The background reader against a stub LMS.
async function background(stored = {}, routes = {}) {
  const store = { ...stored };
  const requests = [];
  const sandbox = vm.createContext({
    Intl, Date, Math, JSON, URL, encodeURIComponent, console,
    chrome: {
      runtime: { id: "ext", getURL: (path = "") => `chrome-extension://ext/${path}`, onMessage: { addListener() {} } },
      storage: { local: { get: async (defaults) => ({ ...defaults, ...Object.fromEntries(Object.entries(store).filter(([key]) => key in defaults)) }), set: async (values) => Object.assign(store, JSON.parse(JSON.stringify(values))) } },
    },
  });
  vm.runInContext(read("deadlines-model.js"), sandbox);
  vm.runInContext(read("deadlines-bg.js"), sandbox);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const fetchImpl = async (url, options = {}) => {
    requests.push(`${options.method || "GET"} ${new URL(url).pathname}`);
    const route = routes[new URL(url).pathname];
    if (!route) return { ok: false, status: 404, url, text: async () => "", json: async () => null };
    const { body, finalUrl = url, status = 200 } = route;
    return { ok: status < 400, status, url: finalUrl, text: async () => body, json: async () => JSON.parse(body) };
  };
  return { store, requests, read: (options) => sandbox.CuimsDeadlinesBg.read({ fetchImpl, ...options }) };
}

test("Refresh on Due: one dashboard page for the key, one service call, then nothing for two minutes", async () => {
  const bg = await background({}, { "/my/": { body: fixture("my.html") }, "/lib/ajax/service.php": { body: fixture("action-events.json") } });
  const first = await bg.read();
  assert.equal(first.state, "ok");
  assert.equal(first.events.length, 5);
  assert.deepEqual(bg.requests, ["GET /my/", "POST /lib/ajax/service.php"]);
  const again = await bg.read();
  assert.equal(again.recent, true);
  assert.equal(bg.requests.length, 2);
});

test("a signed-out LMS is said, never signed into; an open LMS tab's key skips the page and keeps a half-hour gap", async () => {
  const out = await background({}, { "/my/": { body: fixture("login.html"), finalUrl: "https://lms.cuchd.in/login/index.php" } });
  const result = await out.read();
  assert.equal(result.state, "signed-out");
  assert.deepEqual(out.requests, ["GET /my/"]);

  const tab = await background({}, { "/lib/ajax/service.php": { body: fixture("action-events.json") } });
  assert.equal((await tab.read({ sesskey: "Ab3dE5fG7h", gap: 30 * 60_000 })).state, "ok");
  assert.deepEqual(tab.requests, ["POST /lib/ajax/service.php"]);
  await tab.read({ sesskey: "Ab3dE5fG7h", gap: 30 * 60_000 });
  assert.equal(tab.requests.length, 1, "within half an hour of the last read");

  const stale = await background({}, { "/lib/ajax/service.php": { body: JSON.stringify([{ error: true, exception: { errorcode: "invalidsesskey" } }]) } });
  assert.equal((await stale.read({ sesskey: "OldKey1234" })).state, "signed-out");
});

test("both builds load the reader in the background and the key hand-over on LMS pages", () => {
  for (const build of ["firefox", "chrome"]) {
    const manifest = JSON.parse(readFileSync(new URL(`../outputs/cuims-clear-${build}/manifest.json`, import.meta.url), "utf8"));
    const tab = manifest.content_scripts.find((entry) => entry.js.includes("deadlines-tab.js"));
    assert.deepEqual(tab.matches, ["https://lms.cuchd.in/*"], build);
    assert.deepEqual(tab.js, ["deadlines-model.js", "deadlines-tab.js"], build);
    assert.equal(tab.run_at, "document_idle");
  }
  const ff = JSON.parse(read("manifest.json")).background.scripts;
  assert.ok(ff.indexOf("deadlines-bg.js") > ff.indexOf("deadlines-model.js"));
  assert.match(readFileSync(new URL("../outputs/cuims-clear-chrome/service-worker.js", import.meta.url), "utf8"), /"deadlines-model\.js",\s*"deadlines-bg\.js"/);
});
