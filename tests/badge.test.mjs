import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../outputs/cuims-clear-firefox/${name}`, import.meta.url), "utf8");
// Monday 28 Sep 2026, 11:00 IST.
const MONDAY_11 = Date.UTC(2026, 8, 28, 5, 30);

function model() {
  const context = vm.createContext({ Intl, Date, Math, JSON });
  for (const name of ["academic-calendar.js", "attendance-model.js", "attendance-view.js"]) vm.runInContext(read(name), context, { filename: name });
  return context.CuimsAttendance;
}

// The background script against a stub browser: what it puts on the icon.
async function background(stored, { updateAvailable = false } = {}) {
  const calls = [];
  const listeners = [];
  const context = vm.createContext({
    Intl,
    Date: class extends Date {
      constructor(...args) {
        super(...(args.length ? args : [MONDAY_11]));
      }
    },
    Math,
    JSON,
    chrome: {
      action: {
        setBadgeText: async ({ text }) => calls.push(["text", text]),
        setBadgeBackgroundColor: async ({ color }) => calls.push(["color", color]),
        setBadgeTextColor: async () => {},
        setTitle: async ({ title }) => calls.push(["title", title]),
      },
      runtime: { getManifest: () => ({ version: "1.1.0" }) },
      storage: {
        local: { get: async (defaults) => ({ ...defaults, ...stored }) },
        onChanged: { addListener: (fn) => listeners.push(fn) },
      },
    },
    CuimsUpdate: { normalize: (info) => info || {}, available: () => updateAvailable },
  });
  for (const name of ["academic-calendar.js", "attendance-model.js", "badge-bg.js"]) vm.runInContext(read(name), context, { filename: name });
  await new Promise((resolve) => setTimeout(resolve, 10));
  return { calls, listeners, badge: context.CuimsBadge, context };
}

const snapshot = {
  subjects: [
    { code: "A", title: "Networks", attended: 20, delivered: 30 },
    { code: "B", title: "Statistics", attended: 28, delivered: 40 },
    { code: "C", title: "Aptitude", attended: 16, delivered: 16 },
  ],
};

test("the badge counts subjects under the goal and names them; '!' when only the overall rule is broken", () => {
  const A = model();
  const { context } = { context: vm.createContext({}) };
  vm.runInContext(read("badge-bg.js"), context);
  const B = context.CuimsBadge;
  const now = new Date(MONDAY_11);
  const two = B.badgeFor(A.buildAnalytics(snapshot, now));
  assert.equal(two.text, "2");
  assert.equal(two.title, "CUIMS Clear: 2 subjects under 75%: Networks, Statistics; overall under 90%");
  const overallOnly = B.badgeFor(A.buildAnalytics({ subjects: [{ code: "A", title: "A", attended: 80, delivered: 100 }] }, now));
  assert.equal(overallOnly.text, "!");
  assert.equal(B.badgeFor(A.buildAnalytics({ subjects: [{ code: "A", title: "A", attended: 95, delivered: 100 }] }, now)).text, "");
  assert.equal(B.badgeFor(null).text, "");
});

test("the background paints the count from the last read, and stays off when switched off", async () => {
  const on = await background({ attendanceSnapshot: snapshot });
  assert.deepEqual(on.calls.filter(([kind]) => kind === "text"), [["text", "2"]]);
  assert.ok(on.calls.some(([kind, value]) => kind === "color" && value === "#b3261e"));
  assert.equal(on.listeners.length, 1);

  const off = await background({ attendanceSnapshot: snapshot, badgeUnderGoal: false });
  assert.deepEqual(off.calls.filter(([kind]) => kind === "text"), [["text", ""]]);
});

test("a newer version's arrow keeps the icon while it is showing", async () => {
  const update = await background({ attendanceSnapshot: snapshot }, { updateAvailable: true });
  assert.equal(update.calls.length, 0);
});

test("update-bg hands the icon to attendance's badge when no update is showing", () => {
  const source = read("update-bg.js");
  assert.match(source, /if \(!on && globalThis\.CuimsBadge\?\.repaint\)/);
  const manifest = JSON.parse(read("manifest.json"));
  const scripts = manifest.background.scripts;
  assert.ok(scripts.indexOf("badge-bg.js") > scripts.indexOf("attendance-model.js"));
  const worker = readFileSync(new URL("../outputs/cuims-clear-chrome/service-worker.js", import.meta.url), "utf8");
  assert.match(worker, /"badge-bg\.js"/);
});

test("a class still to come in a subject with no skip left says Don't skip; one with room does not", () => {
  const A = model();
  const slots = [
    { weekday: "mon", start: 13 * 60, end: 13 * 60 + 50, shortCode: "A", title: "Networks", kind: "L" },
    { weekday: "mon", start: 9 * 60, end: 9 * 60 + 50, shortCode: "C", title: "Aptitude", kind: "L" },
    { weekday: "mon", start: 15 * 60, end: 15 * 60 + 50, shortCode: "C", title: "Aptitude", kind: "L" },
  ];
  const view = A.buildAnalytics({ ...snapshot, slots, marksDay: "2026-09-28" }, new Date(MONDAY_11), { goal: "strict" });
  const networks = view.subjects.find((row) => row.code === "A");
  assert.equal(networks.today[0].must, true, "under 90%: every class counts");
  const aptitude = view.subjects.find((row) => row.code === "C");
  assert.deepEqual(aptitude.today.map((item) => [item.state, item.must]), [["pending", false], ["next", false]], "room to skip, and a class already over is never flagged");
  const html = A.renderAttendance(view, {});
  assert.match(html, /is-must/);
  assert.match(html, /Don't skip/);
  assert.match(html, /don't skip: no room left/);
});
