#!/usr/bin/env node
// Exhaustive real-extension audit across headless Chrome and Firefox profiles.
// Loads disposable copies of outputs/cuims-clear-{chrome,firefox} in isolated
// temporary profiles (safe for parallel worktrees, zero live portal traffic)
// and hits both the popup (every tab, sub-state, theme, compact width, canvas
// export, keyboard navigation) and mocked CUIMS/LMS portal pages.
//
// Usage:
//   node scripts/browser-audit.mjs
//   node scripts/browser-audit.mjs --browser chrome --out work/e2e/results/audit
//   node scripts/browser-audit.mjs --browser firefox --only popup
import assert from "node:assert/strict";
import http from "node:http";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launchBrowser } from "../work/e2e/browser-launch.mjs";
import { findBrowser } from "./run-browsers.mjs";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);

function parseArgs(argv) {
  const opts = {
    browser: "both",
    only: "both",
    out: path.join(ROOT, "work/e2e/results/audit"),
    themes: ["clear", "st-moritz", "nutcracker", "last-bench", "tokyo-night"],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--browser") opts.browser = argv[++i] || "both";
    else if (arg === "--only") opts.only = argv[++i] || "both";
    else if (arg === "--out") opts.out = path.resolve(argv[++i]);
    else if (arg === "--themes") opts.themes = String(argv[++i] || "").split(",").filter(Boolean);
  }
  assert.ok(["chrome", "firefox", "both"].includes(opts.browser), `--browser must be chrome|firefox|both`);
  assert.ok(["popup", "portal", "both"].includes(opts.only), `--only must be popup|portal|both`);
  return opts;
}

function buildSeed() {
  const now = Date.now();
  const DAY = 86_400_000;
  const campus = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(now + offset * DAY));
  const today = campus(0);
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }).format(new Date(now)).slice(0, 3).toLowerCase();

  // Synthetic 40-class history so Forecast + Wrapped both have rich data.
  const marksA = [];
  const marksB = [];
  for (let i = 28; i >= 1; i -= 1) {
    const d = campus(-i);
    marksA.push([d, 570, i % 5 === 0 ? "a" : "p"]);
    marksB.push([d, 780, i % 7 === 0 ? "a" : "p"]);
  }

  const subjects = [
    { code: "24CST-302", title: "Computer Networks", attended: 32, delivered: 39, leave: { vdl: 2, idl: 0, adl: 0, ml: 0 } },
    { code: "24CSP-305", title: "Competitive Coding-II", attended: 26, delivered: 32, leave: { vdl: 0, idl: 0, adl: 0, ml: 0 } },
    { code: "24SMT-341", title: "Probability and Statistics", attended: 30, delivered: 42, leave: { vdl: 1, idl: 0, adl: 0, ml: 0 } },
    { code: "24TDT-312", title: "Aptitude-III", attended: 16, delivered: 16, leave: { vdl: 0, idl: 0, adl: 0, ml: 0 } },
  ];
  const slots = [
    { weekday, start: 13 * 60, end: 13 * 60 + 50, shortCode: "24CST-302", title: "Computer Networks", kind: "L", room: "1-3-C" },
    { weekday, start: 15 * 60, end: 15 * 60 + 50, shortCode: "24SMT-341", title: "Probability and Statistics", kind: "L", room: "2-1-A" },
    { weekday: weekday === "mon" ? "tue" : "mon", start: 10 * 60, end: 10 * 60 + 50, shortCode: "24CSP-305", title: "Competitive Coding-II", kind: "P", room: "C1-307" },
    { weekday: weekday === "wed" ? "thu" : "wed", start: 11 * 60, end: 11 * 60 + 50, shortCode: "24TDT-312", title: "Aptitude-III", kind: "L", room: "B1-102" },
  ];

  const result = {
    cgpa: 8.48,
    savedAt: now - 180_000,
    semesters: [
      { sem: 1, sgpa: 7.78, courses: [{ code: "24SMT-101", title: "Calculus", credits: 4, grade: "B" }, { code: "24ENG-102", title: "Communication Skills", credits: 2, grade: "A" }, { code: "24CST-103", title: "Programming in C", credits: 3, grade: "B+" }] },
      { sem: 2, sgpa: 8.78, courses: [{ code: "24CSH-103", title: "Data Structures", credits: 4, grade: "B+" }, { code: "24CST-104", title: "Digital Electronics", credits: 3, grade: "A" }, { code: "24CSP-105", title: "Programming Lab", credits: 2, grade: "A+" }] },
      {
        sem: 3,
        sgpa: 8.89,
        courses: [
          { code: "24CST-302", title: "Computer Networks", credits: 4, grade: "A" },
          { code: "24CSP-305", title: "Competitive Coding-II", credits: 2, grade: "A+" },
          { code: "24SMT-341", title: "Probability and Statistics", credits: 3, grade: "B+" },
          { code: "24GPT-321", title: "General Proficiency-III", credits: 1, grade: "Qualified" },
        ],
      },
    ],
  };

  const gpaCalc = {
    edited: true,
    target: "8.60",
    past: [],
    rows: [
      { code: "24CST-302", title: "Computer Networks", credits: "4", grade: "B+" },
      { code: "24CSP-305", title: "Competitive Coding-II", credits: "2", grade: "A+" },
      { code: "24SMT-341", title: "Probability and Statistics", credits: "3", grade: "B+" },
    ],
  };

  const examMarks = {
    current: "26271",
    savedAt: now - 3600_000,
    sessions: {
      26271: {
        label: "CurrentSession-26271",
        savedAt: now - 3600_000,
        subjects: [
          { code: "24CST-302", title: "Computer Networks", items: [{ name: "MST-1", max: 20, got: 17, absent: false }, { name: "MST-2", max: 20, got: 18, absent: false }, { name: "Assignment", max: 10, got: 9, absent: false }] },
          { code: "24CSP-305", title: "Competitive Coding-II", items: [{ name: "Experiment-1", max: 30, got: 29, absent: false }, { name: "Practical MST", max: 15, got: 14, absent: false }] },
          { code: "24SMT-341", title: "Probability and Statistics", items: [{ name: "MST-1", max: 20, got: 14, absent: false }, { name: "MST-2", max: 20, got: 15, absent: false }, { name: "Assignment", max: 10, got: 8, absent: false }] },
        ],
      },
    },
  };

  const deadlines = {
    state: "ok",
    savedAt: now - 300_000,
    events: [
      { id: 101, name: "Lab Worksheet 5", course: "Computer Networks", kind: "Assignment", due: now + 2 * DAY, url: "https://lms.cuchd.in/mod/assign/view.php?id=101" },
      { id: 102, name: "Unit 3 Quiz", course: "Probability and Statistics", kind: "Quiz", due: now + 4 * DAY, url: "https://lms.cuchd.in/mod/quiz/view.php?id=102" },
    ],
  };

  return {
    rateNudge: { done: true },
    founding: { founder: false },
    updateInfo: { latest: "", checkedAt: now },
    clubSeen: { at: now, printed: true, stamped: false },
    cuimsLedger: { since: now - 30 * DAY, captchas: 42, logins: 19, hidden: 31, reads: 84, codes: ["K7mX", "9pQa", "R4tN"] },
    proxyRunBest: 27,
    attendanceLastAttemptAt: now,
    attendanceOwner: "24BCS00000",
    uid: "24BCS00000",
    password: "",
    popupView: "attendance",
    marksPart: "result",
    forecastEnd: campus(45),
    attendanceSnapshot: { fetchedAt: new Date(now - 60_000).toISOString(), marksDay: today, slots, exams: [], subjects, leaves: null },
    attendanceLeaves: {
      v: 2,
      apps: {
        dl: [{ id: "881", kind: "dl", dlType: "vdl", days: [campus(-5)], timings: ["09:30 - 10:20 AM"], state: "approved" }],
        ml: [],
      },
      pending: {},
      dlAt: now - 3 * DAY,
      mlAt: now - 3 * DAY,
      checkedAt: now - 3 * DAY,
    },
    attendanceHistory: {
      v: 1,
      subjects: {
        "24CST302": { attended: 32, delivered: 39, at: now - DAY, marks: marksA },
        "24CSP305": { attended: 26, delivered: 32, at: now - DAY, marks: marksB },
      },
    },
    seenBaseline: {
      v: 1,
      at: now - 2 * DAY,
      owner: "24BCS00000",
      resultSem: 2,
      subjects: { "24CST302": [30, 36], "24CSP305": [26, 32], "24SMT341": [29, 40], "24TDT312": [16, 16] },
      leaves: { 881: "pending" },
      marks: { "24CST302": { "MST-1|20": 14 } },
    },
    attendanceExamMarks: examMarks,
    attendanceResult: result,
    resultReveal: { seenSem: 3, unsealingSem: 0, revealed: [], slipMode: "full", archivedPredictions: {} },
    gpaCalc,
    lmsDeadlines: deadlines,
  };
}

// Runs inside popup.html for BOTH Chrome and Firefox so assertions are identical.
async function popupAuditDriver(endpoint, seed, themes, isFirefox) {
  const checks = [];
  const failures = [];
  const errors = [];
  const screenshots = {};

  window.addEventListener("error", (event) => errors.push(`error: ${event.message}`));
  window.addEventListener("unhandledrejection", (event) => errors.push(`rejection: ${String(event.reason)}`));

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const raf2 = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const wait = async (predicate, label, timeout = 10000) => {
    const end = Date.now() + timeout;
    while (!predicate()) {
      if (Date.now() > end) throw new Error(`Timed out waiting for ${label}`);
      await sleep(25);
    }
    await raf2();
  };
  const setStorage = (values) => new Promise((resolve) => chrome.storage.local.set(values, resolve));
  const clearAndSet = (values) => new Promise((resolve) => chrome.storage.local.clear(() => chrome.storage.local.set(values, resolve)));
  const record = (ok, label, detail = "") => {
    if (ok) checks.push(label);
    else failures.push(detail ? `${label}: ${detail}` : label);
  };
  const isVisible = (el) => {
    if (!el || el.hidden) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const scanGlitches = (tag) => {
    const view = document.querySelector(".view:not([hidden])");
    record(Boolean(view), `${tag}: active view visible`);
    if (!view) return;
    const text = view.innerText || "";
    record(!/\b(?:NaN|undefined|Infinity)\b/.test(text), `${tag}: no NaN/undefined/Infinity`, text.match(/\b(?:NaN|undefined|Infinity)\b/)?.[0] || "");
    const viewsBox = document.querySelector("#views");
    if (viewsBox) {
      const overflow = viewsBox.scrollWidth - viewsBox.clientWidth;
      record(overflow <= 2, `${tag}: no horizontal overflow in #views`, `scrollWidth=${viewsBox.scrollWidth} clientWidth=${viewsBox.clientWidth}`);
    }
    // Segmented controls (.goal) must stay on one clean horizontal row.
    for (const group of view.querySelectorAll(".goal")) {
      if (!isVisible(group)) continue;
      const gRect = group.getBoundingClientRect();
      const buttons = [...group.querySelectorAll('button[role="radio"]')].filter(isVisible);
      if (buttons.length < 2) continue;
      const firstTop = buttons[0].getBoundingClientRect().top;
      const wrapped = buttons.some((btn) => Math.abs(btn.getBoundingClientRect().top - firstTop) > 3);
      const clipped = buttons.some((btn) => btn.getBoundingClientRect().right > gRect.right + 2 || btn.getBoundingClientRect().width < 32);
      record(!wrapped && !clipped, `${tag}: .goal (${group.getAttribute("aria-label") || "group"}) single row & unclipped`, `wrapped=${wrapped} clipped=${clipped}`);
    }
    // Action button groups must not overlap or collapse.
    for (const sel of [".rs-env-actions", ".rs-slip-actions", ".receipt-actions", ".open-nav"]) {
      for (const bar of document.querySelectorAll(sel)) {
        if (!isVisible(bar)) continue;
        const items = [...bar.querySelectorAll("button, a")].filter((n) => !n.hidden);
        const rects = items.map((n) => n.getBoundingClientRect());
        const collapsed = rects.some((r) => r.width < 24 || r.height < 20);
        let overlap = false;
        for (let i = 0; i < rects.length; i += 1) {
          for (let j = i + 1; j < rects.length; j += 1) {
            const a = rects[i];
            const b = rects[j];
            if (!(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)) overlap = true;
          }
        }
        record(!collapsed && !overlap, `${tag}: ${sel} buttons well-formed`, `collapsed=${collapsed} overlap=${overlap}`);
      }
    }
    // Any drawn SVG chart must have non-zero geometry.
    for (const svg of view.querySelectorAll(".fc-chart svg")) {
      if (!isVisible(svg)) continue;
      const r = svg.getBoundingClientRect();
      record(r.width > 40 && r.height > 40, `${tag}: SVG chart non-empty`, `${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  };
  const snap = async (name) => {
    if (!isFirefox || !globalThis.browser?.tabs?.captureVisibleTab) return;
    await raf2();
    try {
      screenshots[name] = await browser.tabs.captureVisibleTab({ format: "png" });
    } catch {}
  };
  const clickTab = async (id, readySel) => {
    document.querySelector(`#tab-${id}`).click();
    await wait(() => !document.querySelector(`#view-${id}`).hidden && (!readySel || document.querySelector(`#view-${id} ${readySel}`)), `tab ${id}`);
  };
  const canvasHasPixels = (canvas) => {
    if (!canvas || !canvas.width || !canvas.height) return false;
    const ctx = canvas.getContext("2d");
    const data = ctx.getImageData(0, 0, Math.min(canvas.width, 400), Math.min(canvas.height, 400)).data;
    const seen = new Set();
    for (let i = 0; i < data.length; i += 40) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    return seen.size >= 2;
  };

  try {
    if (!sessionStorage.getItem("cc-audit-seeded")) {
      sessionStorage.setItem("cc-audit-seeded", "1");
      await clearAndSet(seed);
      location.reload();
      return;
    }
    await wait(() => document.querySelector("#view-attendance .course-list"), "initial attendance render");

    // 1. Multi-theme matrix across core views.
    const expectedSig = { clear: "", "st-moritz": "alpine", nutcracker: "nutcracker", "last-bench": "chalk", "tokyo-night": "" };
    for (const theme of themes) {
      await setStorage({ theme });
      await wait(() => document.documentElement.dataset.theme === theme, `theme ${theme}`);
      record((document.documentElement.dataset.signature || "") === (expectedSig[theme] || ""), `theme ${theme}: signature matches`);

      await clickTab("attendance", ".course-list");
      record(/Semester 3 result posted/.test(document.querySelector("#view-attendance").textContent), `theme ${theme}: insights announces Semester 3 result`);
      scanGlitches(`${theme}/attendance`);

      await clickTab("forecast", ".fc-hero");
      const firstSubj = document.querySelector("#view-forecast [data-subject]");
      if (firstSubj && firstSubj.getAttribute("aria-expanded") !== "true") {
        firstSubj.click();
        await wait(() => document.querySelector("#view-forecast .fc-detail"), "forecast detail");
      }
      scanGlitches(`${theme}/forecast`);

      await clickTab("marks", "[data-marks-part='result']");
      document.querySelector("[data-marks-part='result']").click();
      await wait(() => document.querySelector("#view-marks .rs-hero"), "marks result revealed");
      for (const d of document.querySelectorAll("#view-marks details")) d.setAttribute("open", "");
      await raf2();
      record(Boolean(document.querySelector("#view-marks .rs-diff")), `theme ${theme}: prediction diff renders`);
      record(Boolean(document.querySelector("#view-marks .rs-decoder")), `theme ${theme}: internals decoder renders`);
      record(Boolean(document.querySelector("#view-marks .rs-slip")), `theme ${theme}: result slip card renders`);
      scanGlitches(`${theme}/marks-result`);
      if (theme === "nutcracker") await snap("popup-marks-result-nutcracker");

      await clickTab("due", ".due-group");
      scanGlitches(`${theme}/due`);

      await clickTab("theme", ".theme-card");
      record(Boolean(document.querySelector('[data-theme-id="st-moritz"]')) && Boolean(document.querySelector('[data-theme-id="nutcracker"]')), `theme ${theme}: holiday themes listed`);
      scanGlitches(`${theme}/theme`);
    }

    // 2. Sealed -> step-by-step unseal -> revealed flow (St. Moritz).
    await setStorage({ theme: "st-moritz", resultReveal: { seenSem: 2, unsealingSem: 0, revealed: [], slipMode: "full", archivedPredictions: {} } });
    await wait(() => document.querySelector("#view-marks .rs-envelope") || !document.querySelector("#marks-dot").hidden, "sealed result");
    await clickTab("marks", ".rs-envelope");
    const envText = document.querySelector("#view-marks").textContent;
    record(!document.querySelector("#marks-dot").hidden, "sealed: #marks-dot shown");
    record(!/8\.89|8\.48/.test(envText), "sealed: zero SGPA/CGPA spoiler");
    scanGlitches("st-moritz/marks-sealed");
    await snap("popup-marks-sealed-st-moritz");

    document.querySelector('[data-result-unseal="step"]').click();
    await wait(() => document.querySelector('[data-result-flip="0"]'), "step unseal list");
    document.querySelector('[data-result-flip="0"]').click();
    await wait(() => /1 of 4 revealed/.test(document.querySelector("#view-marks").textContent), "first course flipped");
    record(/9\.00/.test(document.querySelector("#view-marks .fc-big").textContent), "step unseal: running SGPA updates live");
    scanGlitches("st-moritz/marks-unsealing");

    document.querySelector('[data-result-unseal="all"]').click();
    await wait(() => document.querySelector("#view-marks .rs-hero .rs-sems"), "full unseal");
    record(document.querySelector("#marks-dot").hidden, "unsealed: #marks-dot clears");

    // 3. Offline 1080x1920 Result Slip canvas across all 3 privacy modes.
    const latest = CuimsMarks.latestSemester(seed.attendanceResult);
    for (const mode of ["full", "summary", "cleared"]) {
      const canvas = CuimsResultView.drawResultSlip(latest, { mode });
      record(canvas && canvas.width === 1080 && canvas.height === 1920 && canvasHasPixels(canvas), `slip canvas (${mode}): 1080x1920 non-blank`);
    }

    // 4. Traffic Shield on portal-busy.
    await setStorage({ attendanceStatus: { working: false, error: "CUIMS is busy.", code: "portal-busy" } });
    await wait(() => document.querySelector("#view-marks .rs-shield"), "traffic shield");
    scanGlitches("st-moritz/marks-shield");
    await setStorage({ attendanceStatus: null });

    // 5. Internals + GPA calculator caret & layout check.
    document.querySelector('[data-marks-part="internals"]').click();
    await wait(() => document.querySelector("#view-marks .mk-hero"), "marks internals");
    scanGlitches("st-moritz/marks-internals");

    document.querySelector('[data-marks-part="gpa"]').click();
    await wait(() => document.querySelector("#gpa-r0-credits"), "marks gpa");
    const creditInput = document.querySelector("#gpa-r0-credits");
    creditInput.focus();
    creditInput.value = "3";
    creditInput.dispatchEvent(new Event("input", { bubbles: true }));
    await raf2();
    record(document.activeElement === creditInput, "gpa: typing keeps focus in field");
    scanGlitches("st-moritz/marks-gpa");

    // 6. Even-2027 pre-class 0/0 Fresh slate forecast check.
    const freshSnap = {
      ...seed.attendanceSnapshot,
      subjects: seed.attendanceSnapshot.subjects.map((s) => ({ ...s, attended: 0, delivered: 0 })),
    };
    await setStorage({ attendanceSnapshot: freshSnap, attendanceHistory: null });
    await clickTab("forecast", ".fc-hero");
    await wait(() => /Fresh slate/.test(document.querySelector("#view-forecast").textContent), "fresh slate forecast");
    record(/Semester budget/.test(document.querySelector("#view-forecast").textContent), "fresh forecast: shows semester budget");
    scanGlitches("st-moritz/forecast-fresh");
    await setStorage({ attendanceSnapshot: seed.attendanceSnapshot, attendanceHistory: seed.attendanceHistory });

    // 7. Login, Settings, & 1.0 Club (Receipt + Proxy Run + Wrapped closing card).
    await clickTab("login", "#settings-form");
    scanGlitches("st-moritz/login");

    await clickTab("settings", "#academic-calendar");
    scanGlitches("st-moritz/settings");

    await clickTab("club", ".proxy-canvas");
    await wait(() => document.querySelector("#view-club .receipt"), "club receipt");
    record(canvasHasPixels(document.querySelector("#view-club .proxy-canvas")), "club: Proxy Run canvas draws");
    const wStats = CuimsWrapped.stats({ snapshot: seed.attendanceSnapshot, history: seed.attendanceHistory, ledger: seed.cuimsLedger, best: 27, result: seed.attendanceResult, marks: seed.attendanceExamMarks });
    record(Boolean(wStats?.ending?.sem === 3), "wrapped: computes ending summary with result");
    const wCards = CuimsWrapped.cards(wStats, { brand: "#181a17", paper: "#ededec", muted: "#b0b1b0", line: "#363835", accent: "#b7f34a", bad: "#c9553f" }, false);
    const endingCanvas = CuimsWrapped.draw(wCards[wCards.length - 2], wCards.length - 2, wCards.length);
    record(endingCanvas.width === 1080 && endingCanvas.height === 1920 && canvasHasPixels(endingCanvas), "wrapped: How it ended card draws 1080x1920");
    scanGlitches("st-moritz/club");
    await snap("popup-club-st-moritz");

    // 8. Compact 368px width check + Keyboard rail navigation.
    document.body.style.width = "368px";
    await clickTab("marks", ".mk-part");
    document.querySelector('[data-marks-part="result"]').click();
    await wait(() => document.querySelector("#view-marks .rs-hero"), "compact marks result");
    scanGlitches("compact-368/marks-result");
    document.body.style.width = "";

    const attTab = document.querySelector("#tab-attendance");
    attTab.focus();
    attTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await wait(() => document.querySelector("#tab-forecast").getAttribute("aria-selected") === "true", "keyboard ArrowDown");
    record(document.activeElement === document.querySelector("#tab-forecast"), "keyboard: ArrowDown moves tab & focus");

    record(errors.length === 0, "popup: zero runtime page errors", errors.join("; "));
    await fetch(endpoint, { method: "POST", body: JSON.stringify({ checks, failures, errors, screenshots }) });
  } catch (error) {
    failures.push(`driver exception: ${error?.stack || error}`);
    await fetch(endpoint, { method: "POST", body: JSON.stringify({ checks, failures, errors, screenshots }) });
  }
}

async function auditPopup(browserName, outDir, themes) {
  const pkg = path.join(ROOT, `outputs/cuims-clear-${browserName}`);
  const temp = mkdtempSync(path.join(tmpdir(), `cc-audit-popup-${browserName}-`));
  const extDir = path.join(temp, "extension");
  const profileDir = path.join(temp, "profile");
  cpSync(pkg, extDir, { recursive: true });

  let finish;
  const done = new Promise((resolve) => (finish = resolve));
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" });
      res.end("ok");
      finish(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}/report`;

  const manifest = JSON.parse(readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  manifest.host_permissions = [...(manifest.host_permissions || []), "http://127.0.0.1/*"];
  if (browserName === "firefox") {
    manifest.host_permissions.push("<all_urls>");
    manifest.permissions = [...new Set([...(manifest.permissions || []), "tabs"])];
    manifest.background.scripts.push("audit-open.js");
    writeFileSync(
      path.join(extDir, "audit-open.js"),
      `let opened = false;
async function openAudit() {
  if (opened) return;
  opened = true;
  await browser.tabs.create({ url: browser.runtime.getURL("popup.html") });
}
browser.runtime.onInstalled.addListener(openAudit);
openAudit();`,
    );
  }
  writeFileSync(path.join(extDir, "manifest.json"), JSON.stringify(manifest));

  const seed = buildSeed();
  const driverCode = `(${popupAuditDriver.toString()})(${JSON.stringify(endpoint)}, ${JSON.stringify(seed)}, ${JSON.stringify(themes)}, ${JSON.stringify(browserName === "firefox")});`;
  writeFileSync(path.join(extDir, "audit-popup.js"), driverCode);
  const popupHtml = readFileSync(path.join(extDir, "popup.html"), "utf8");
  writeFileSync(path.join(extDir, "popup.html"), popupHtml.replace("</body>", '<script src="audit-popup.js"></script></body>'));

  const browser = await launchBrowser(browserName, { profileDir });
  try {
    const id = await browser.installExtension(extDir);
    if (browserName === "chrome") {
      const page = (await browser.pages())[0] || (await browser.newPage());
      await page.setViewport({ width: 440, height: 600, deviceScaleFactor: 2 });
      await page.goto(`chrome-extension://${id}/popup.html`);
    }
    const report = await Promise.race([
      done,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`${browserName} popup audit timed out after 60s`)), 60_000)),
    ]);

    // Save Firefox screenshots if returned, and capture crisp Chrome shots directly.
    const shotDir = path.join(outDir, browserName);
    mkdirSync(shotDir, { recursive: true });
    for (const [name, dataUrl] of Object.entries(report.screenshots || {})) {
      const base64 = String(dataUrl).split(",")[1];
      if (base64) writeFileSync(path.join(shotDir, `${name}.png`), Buffer.from(base64, "base64"));
    }
    if (browserName === "chrome") {
      const pages = await browser.pages();
      const page = pages.find((p) => p.url().includes("popup.html")) || pages[0];
      if (page) {
        await page.setViewport({ width: 440, height: 600, deviceScaleFactor: 2 });
        await page.click("#tab-marks");
        await page.waitForSelector("[data-marks-part='result']");
        await page.click("[data-marks-part='result']");
        await page.waitForSelector(".rs-hero");
        await page.screenshot({ path: path.join(shotDir, "popup-marks-result-st-moritz.png") });
      }
    }
    return { checks: report.checks || [], failures: report.failures || [], errors: report.errors || [] };
  } finally {
    await browser.close();
    server.close();
    rmSync(temp, { recursive: true, force: true });
  }
}

const TIMETABLE_FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My Time Table</title></head><body>
<div class="inner-wrapper"><div class="form_header">My Time Table</div>
<table class="table table-bordered" id="grdMain"><tbody>
  <tr><th>Timing</th><th>Mon</th><th>Tue</th><th>Wed</th></tr>
  <tr><td>12:50 - 1:40 PM</td><td>&nbsp;</td><td>&nbsp;</td><td>24CSP-305:P::GP-A: By Asha Rao(E10001) at Block-C1-307</td></tr>
  <tr><td>09:30 - 10:20 AM</td><td>24CST-302:L::GP-All: By Meena Iyer(E10003) at Block-B1-405-A</td><td>24SMT-341:L::GP-All: By Ravi Kumar(E10002) at Block-B1-314</td><td>&nbsp;</td></tr>
</tbody></table>
<table id="ContentPlaceHolder1_grdCourseDetail">
  <tr><th>Course Code</th><th>Title</th></tr>
  <tr><td>24CSP-305</td><td>Competitive Coding-II</td></tr>
  <tr><td>24SMT-341</td><td>Probability and Statistics</td></tr>
  <tr><td>24CST-302</td><td>Computer Networks</td></tr>
</table></div></body></html>`;

const LMS_FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My Courses</title></head><body>
<header id="page-header"></header><div id="region-main">
  <div class="mc-card" data-name="CONT_24CST-302 :: COMPUTER NETWORKS" data-url="https://lms.cuchd.in/course/view.php?id=101"></div>
  <div class="mc-card" data-name="24CST-302_24BCS_601A_ALL :: COMPUTER NETWORKS" data-url="https://lms.cuchd.in/course/view.php?id=102"></div>
  <div class="mc-card" data-name="CONT_24CSP-305 :: COMPETITIVE CODING-II" data-url="https://lms.cuchd.in/course/view.php?id=103"></div>
  <div class="mc-card" data-name="24CSP-305_24BCS_601A_ALL :: COMPETITIVE CODING-II" data-url="https://lms.cuchd.in/course/view.php?id=104"></div>
</div></body></html>`;

async function auditPortal(browserName, outDir) {
  const pkg = path.join(ROOT, `outputs/cuims-clear-${browserName}`);
  const temp = mkdtempSync(path.join(tmpdir(), `cc-audit-portal-${browserName}-`));
  const extDir = path.join(temp, "extension");
  const profileDir = path.join(temp, "profile");
  cpSync(pkg, extDir, { recursive: true });

  const manifest = JSON.parse(readFileSync(path.join(extDir, "manifest.json"), "utf8"));
  for (const cs of manifest.content_scripts || []) {
    if (!cs.world || cs.world === "ISOLATED") cs.js = ["audit-bridge.js", ...cs.js];
  }
  writeFileSync(path.join(extDir, "manifest.json"), JSON.stringify(manifest));
  writeFileSync(
    path.join(extDir, "audit-bridge.js"),
    `if (!globalThis.__ccAuditBridge) {
  globalThis.__ccAuditBridge = true;
  document.addEventListener("cc-audit-set", (event) => {
    const { id, values } = JSON.parse(event.detail);
    chrome.storage.local.set(values, () => document.documentElement.setAttribute("data-cc-audit-ack", String(id)));
  });
}`,
  );

  const resultHtml = readFileSync(path.join(ROOT, "tests/fixtures/cuims/result.html"), "utf8");
  const rawMarksHtml = readFileSync(path.join(ROOT, "tests/fixtures/cuims/marks-current.html"), "utf8");
  // On live CUIMS, jQuery UI decorates #accordion headers with .ui-accordion-header.
  const marksHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Marks View</title></head><body><div class="inner-wrapper">${rawMarksHtml.replace(/<h3>/gi, '<h3 class="ui-accordion-header">')}</div></body></html>`;
  const fixtures = {
    "/result.aspx": resultHtml,
    "/frmStudentMarksView.aspx": marksHtml,
    "/frmMyTimeTable.aspx": TIMETABLE_FIXTURE,
    "/my/courses.php": LMS_FIXTURE,
  };

  const browser = await launchBrowser(browserName, { profileDir });
  const checks = [];
  const failures = [];
  const errors = [];
  const record = (ok, label, detail = "") => {
    if (ok) checks.push(label);
    else failures.push(detail ? `${label}: ${detail}` : label);
  };
  let seq = 0;

  try {
    const page = (await browser.pages())[0] || (await browser.newPage());
    await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 2 });
    await browser.installExtension(extDir);
    await new Promise((resolve) => setTimeout(resolve, 500));
    page.on("pageerror", (err) => errors.push(err.message));
    await page.setRequestInterception(true);
    page.on("request", async (req) => {
      try {
        const url = new URL(req.url());
        if ((url.origin === "https://students.cuchd.in" || url.origin === "https://lms.cuchd.in") && fixtures[url.pathname]) {
          await req.respond({ status: 200, contentType: "text/html; charset=utf-8", body: fixtures[url.pathname] });
        } else {
          await req.respond({ status: 204, body: "" });
        }
      } catch {}
    });

    const setExt = async (values) => {
      const id = ++seq;
      await page.evaluate((payload) => document.dispatchEvent(new CustomEvent("cc-audit-set", { detail: JSON.stringify(payload) })), { id, values });
      await page.waitForFunction((target) => document.documentElement.getAttribute("data-cc-audit-ack") === String(target), {}, id);
    };

    const shotDir = path.join(outDir, browserName);
    mkdirSync(shotDir, { recursive: true });

    // Seed theme on first portal load, then audit result, marks, timetable, LMS across themes.
    await page.goto("https://students.cuchd.in/result.aspx", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });

    const themeSpecs = [
      ["clear", ""],
      ["st-moritz", "alpine"],
      ["nutcracker", "nutcracker"],
    ];
    for (const [themeId, sig] of themeSpecs) {
      await setExt({ theme: themeId, themeCuims: true, cuimsTidy: true, lmsClear: true });
      await page.goto("https://students.cuchd.in/result.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });
      await page.waitForFunction((expected) => (document.documentElement.dataset.ccSignature || "") === expected, { timeout: 8_000 }, sig);
      const resCheck = await page.evaluate(() => ({
        hero: document.querySelector(".cc-res-hero")?.textContent || "",
        targets: document.querySelectorAll(".cc-res-targets li").length,
        gradeCells: document.querySelectorAll("td.cc-grade-cell").length,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      record(resCheck.hero.includes("8.78") && resCheck.targets === 4 && resCheck.gradeCells >= 4, `portal result (${themeId}): hero, targets & grade cells`);
      record(resCheck.overflow <= 2, `portal result (${themeId}): no horizontal overflow`, `overflow=${resCheck.overflow}`);
      if (sig) await page.screenshot({ path: path.join(shotDir, `portal-result-${themeId}.png`) });

      // Marks View
      await page.goto("https://students.cuchd.in/frmStudentMarksView.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-mk-hero", { timeout: 10_000 });
      const mkTiles = await page.$$eval(".cc-mk-subject", (nodes) => nodes.length);
      record(mkTiles >= 4, `portal marks (${themeId}): summary hero + ${mkTiles} tiles`);
      if (themeId === "nutcracker") await page.screenshot({ path: path.join(shotDir, `portal-marks-${themeId}.png`) });

      // My Time Table
      await page.goto("https://students.cuchd.in/frmMyTimeTable.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-tt-grid", { timeout: 10_000 });
      const ttCards = await page.$$eval(".cc-class", (nodes) => nodes.length);
      record(ttCards >= 3, `portal timetable (${themeId}): ${ttCards} classes rendered`);

      // LMS Courses
      await page.goto("https://lms.cuchd.in/my/courses.php", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-course-list", { timeout: 10_000 });
      const lmsState = await page.evaluate(() => ({
        rows: document.querySelectorAll(".cc-course-row").length,
        sig: document.documentElement.dataset.ccSignature || "",
      }));
      record(lmsState.rows === 2 && lmsState.sig === sig, `portal LMS (${themeId}): paired rows & signature`, JSON.stringify(lmsState));
      if (themeId === "st-moritz") await page.screenshot({ path: path.join(shotDir, `portal-lms-${themeId}.png`) });
    }

    // Verify cuimsTidy: false hides .cc-res cleanly.
    await page.goto("https://students.cuchd.in/result.aspx", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });
    await setExt({ cuimsTidy: false });
    await page.waitForFunction(() => !document.documentElement.classList.contains("cc-tidy"), { timeout: 6_000 });
    const hidden = await page.$eval(".cc-res", (el) => getComputedStyle(el).display === "none");
    record(hidden, "portal result: cuimsTidy=false hides .cc-res cleanly");
    record(errors.length === 0, "portal: zero runtime page errors", errors.join("; "));
    return { checks, failures, errors };
  } finally {
    await browser.close();
    rmSync(temp, { recursive: true, force: true });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const browsers = opts.browser === "both" ? ["chrome", "firefox"] : [opts.browser];
  mkdirSync(opts.out, { recursive: true });

  for (const name of browsers) {
    const bin = findBrowser(name);
    if (!bin) {
      console.error(`Missing ${name} binary. Set ${name === "firefox" ? "FIREFOX_BIN" : "CHROME_BIN"}.`);
      process.exit(1);
    }
    process.env[name === "firefox" ? "FIREFOX_BIN" : "CHROME_BIN"] = bin;
  }

  const summary = { at: new Date().toISOString(), results: {} };
  let totalChecks = 0;
  let totalFailures = 0;

  for (const name of browsers) {
    const entry = {};
    if (opts.only === "both" || opts.only === "popup") {
      entry.popup = await auditPopup(name, opts.out, opts.themes);
      totalChecks += entry.popup.checks.length;
      totalFailures += entry.popup.failures.length;
      console.log(`[${name}] popup: ${entry.popup.checks.length} passed, ${entry.popup.failures.length} failed`);
      for (const fail of entry.popup.failures) console.error(`  FAIL (${name} popup): ${fail}`);
    }
    if (opts.only === "both" || opts.only === "portal") {
      entry.portal = await auditPortal(name, opts.out);
      totalChecks += entry.portal.checks.length;
      totalFailures += entry.portal.failures.length;
      console.log(`[${name}] portal: ${entry.portal.checks.length} passed, ${entry.portal.failures.length} failed`);
      for (const fail of entry.portal.failures) console.error(`  FAIL (${name} portal): ${fail}`);
    }
    summary.results[name] = entry;
  }

  writeFileSync(path.join(opts.out, "report.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`Audit report written to ${path.relative(ROOT, path.join(opts.out, "report.json"))} (${totalChecks} passed, ${totalFailures} failed)`);
  if (totalFailures > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
