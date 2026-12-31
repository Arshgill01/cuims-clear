#!/usr/bin/env node
// Exhaustive real-extension audit across headless Chrome and Firefox profiles.
// Loads disposable copies of outputs/cuims-clear-{chrome,firefox} in isolated
// temporary profiles (safe for parallel worktrees, zero live portal traffic)
// and hits both the popup (every tab, sub-state, theme, reduced motion, compact
// width, canvas export, keyboard navigation) and mocked CUIMS/LMS portal pages
// with realistic CUIMS chrome & CSS, geometry/balance/contrast/overlay checks,
// and responsive narrow-viewport checks.
//
// Usage:
//   node scripts/browser-audit.mjs
//   node scripts/browser-audit.mjs --browser chrome --out work/e2e/results/audit
//   node scripts/browser-audit.mjs --browser firefox --only popup
import assert from "node:assert/strict";
import http from "node:http";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    themes: ["clear", "st-moritz", "nutcracker", "last-bench", "tokyo-night", "founders", "founders-black"],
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
      { id: 100, name: "Overdue Lab Report", course: "Computer Networks", kind: "Assignment", due: now - 2 * DAY, url: "https://lms.cuchd.in/mod/assign/view.php?id=100" },
      { id: 101, name: "Lab Worksheet 5", course: "Computer Networks", kind: "Assignment", due: now + 2 * DAY, url: "https://lms.cuchd.in/mod/assign/view.php?id=101" },
      { id: 102, name: "Unit 3 Quiz", course: "Probability and Statistics", kind: "Quiz", due: now + 4 * DAY, url: "https://lms.cuchd.in/mod/quiz/view.php?id=102" },
    ],
  };

  return {
    rateNudge: { done: true },
    founding: { founder: true },
    themeMotion: true,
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
    attendanceCourseInfo: {
      savedAt: now - 3600_000,
      courses: {
        "24CST302": { credit: 4 },
        "24CSP305": { credit: 2 },
        "24SMT341": { credit: 3 },
      },
    },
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
  const getStorage = (keys) => new Promise((resolve) => chrome.storage.local.get(keys, resolve));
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
  const gpuOnlyAnimations = () => {
    const allowed = new Set(["transform", "opacity", "offset", "computedOffset", "easing", "composite"]);
    const running = document.getAnimations().filter((a) => a.playState === "running" && typeof a.animationName === "string");
    const bad = [];
    for (const anim of running) {
      for (const kf of anim.effect?.getKeyframes?.() || []) {
        for (const prop of Object.keys(kf)) {
          if (!allowed.has(prop)) bad.push(`${anim.animationName || "anim"}:${prop}`);
        }
      }
    }
    return { count: running.length, bad };
  };

  try {
    if (!sessionStorage.getItem("cc-audit-seeded")) {
      sessionStorage.setItem("cc-audit-seeded", "1");
      await clearAndSet(seed);
      location.reload();
      return;
    }
    await wait(() => document.querySelector("#view-attendance .course-list"), "initial attendance render");

    // Firefox opens popup.html as a full tab; constrain to 440px to match Chrome's popup frame.
    if (isFirefox) {
      document.documentElement.style.maxWidth = "440px";
      document.body.style.maxWidth = "440px";
      await raf2();
    }

    // 1. Multi-theme matrix across core views (including Founding 100 & Black Card).
    const expectedSig = {
      clear: "",
      "st-moritz": "alpine",
      nutcracker: "nutcracker",
      "last-bench": "chalk",
      "tokyo-night": "",
      founders: "founders",
      "founders-black": "black",
    };
    for (const theme of themes) {
      await setStorage({ theme, themeMotion: true });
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

      // Signature animation + GPU-only keyframe check on st-moritz & nutcracker.
      if (theme === "st-moritz" || theme === "nutcracker") {
        const osReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const railAnim = getComputedStyle(document.querySelector(".rail"), "::before").animationName;
        const heroAnim = getComputedStyle(document.querySelector("#view-forecast .fc-hero"), "::before").animationName;
        const animReport = gpuOnlyAnimations();
        if (osReduced) {
          record(railAnim === "none" && heroAnim === "none" && animReport.count === 0, `theme ${theme}: OS prefers-reduced-motion suppresses all animations`, `rail=${railAnim} hero=${heroAnim} count=${animReport.count}`);
        } else {
          record(railAnim !== "none" && heroAnim !== "none" && animReport.count > 0, `theme ${theme}: signature animations running`, `rail=${railAnim} hero=${heroAnim} count=${animReport.count}`);
          record(animReport.bad.length === 0, `theme ${theme}: running animations are GPU-only (transform/opacity)`, animReport.bad.join(", "));
        }
      }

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
      const lateEl = document.querySelector("#view-due .due-item.is-late .due-when b");
      const dueMutedEl = document.querySelector("#view-due .due-item:not(.is-late) .due-when");
      if (lateEl && dueMutedEl) {
        const lateColor = getComputedStyle(lateEl).color;
        const mutedColor = getComputedStyle(dueMutedEl).color;
        const bodyColor = getComputedStyle(document.body).color;
        record(lateColor !== mutedColor && lateColor !== bodyColor, `theme ${theme}: .due-item.is-late .due-when b has distinct danger colour`, `late=${lateColor} muted=${mutedColor} body=${bodyColor}`);
      } else {
        record(false, `theme ${theme}: overdue .due-item.is-late rendered`);
      }
      scanGlitches(`${theme}/due`);

      await clickTab("theme", ".theme-card");
      record(Boolean(document.querySelector('[data-theme-id="st-moritz"]')) && Boolean(document.querySelector('[data-theme-id="nutcracker"]')), `theme ${theme}: holiday themes listed`);
      scanGlitches(`${theme}/theme`);
    }

    // 1b. themeMotion: false disables all running animations in signature themes (st-moritz & nutcracker).
    for (const theme of ["st-moritz", "nutcracker"]) {
      await setStorage({ theme, themeMotion: true });
      await wait(() => document.documentElement.dataset.theme === theme && !("motion" in document.documentElement.dataset), `motion on ${theme}`);
      await clickTab("theme", "#themeMotion");
      const motionBox = document.querySelector("#themeMotion");
      record(Boolean(motionBox) && motionBox.checked === true, `${theme}: #themeMotion switch checked by default`);
      motionBox.click();
      await wait(() => document.documentElement.dataset.motion === "off", `${theme}: data-motion=off`);
      await clickTab("forecast", ".fc-hero");
      await raf2();
      const railAnimOff = getComputedStyle(document.querySelector(".rail"), "::before").animationName;
      const heroAnimOff = getComputedStyle(document.querySelector("#view-forecast .fc-hero"), "::before").animationName;
      const runningThemeOff = document.getAnimations().filter((a) => {
        if (a.playState !== "running" || typeof a.animationName !== "string") return false;
        const infinite = a.effect?.getComputedTiming?.().iterations === Infinity;
        return infinite || /^(?:a-|n-|k-|f-)/.test(a.animationName);
      });
      record(
        railAnimOff === "none" && heroAnimOff === "none" && runningThemeOff.length === 0,
        `${theme}: themeMotion=false stops all signature animations`,
        `rail=${railAnimOff} hero=${heroAnimOff} running=${runningThemeOff.map((a) => a.animationName).join(",") || "0"}`,
      );
      await setStorage({ themeMotion: true });
      await wait(() => !("motion" in document.documentElement.dataset), `${theme}: motion restored`);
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

    // 2b. Result edge states:
    // (c) Switching all 3 [data-slip-mode] modes without leaking UID.
    for (const mode of ["summary", "cleared", "full"]) {
      const btn = document.querySelector(`#view-marks [data-slip-mode="${mode}"]`);
      btn.click();
      await wait(() => document.querySelector(`#view-marks [data-slip-mode="${mode}"]`)?.getAttribute("aria-checked") === "true", `slip mode ${mode}`);
      const preview = document.querySelector("#view-marks .rs-slip-preview")?.textContent || "";
      record(!preview.includes("24BCS00000"), `slip mode (${mode}): preview omits UID`);
    }

    // (d) "Start fresh for next semester" archives prediction, jumps to GPA, and diff still renders on Result tab.
    const nextSemBtn = document.querySelector("#view-marks [data-result-next-sem]");
    record(Boolean(nextSemBtn), "result: Start fresh for next semester button present");
    if (nextSemBtn) {
      nextSemBtn.click();
      await wait(() => document.querySelector('#view-marks [data-marks-part="gpa"]')?.getAttribute("aria-checked") === "true", "switched to GPA after Start fresh");
      document.querySelector('#view-marks [data-marks-part="result"]').click();
      await wait(() => document.querySelector("#view-marks .rs-hero") && !document.querySelector("#view-marks [data-result-next-sem]"), "returned to Result tab with archived prediction");
      const storedReveal = (await getStorage(["resultReveal"])).resultReveal;
      record(Boolean(storedReveal?.archivedPredictions?.[3]?.rows?.length), "result: prediction archived for Sem 3");
      record(Boolean(document.querySelector("#view-marks .rs-diff")), "result: diff still renders from archivedPredictions");
    }

    // (a) Staged/provisional result (0.00 SGPA, stale CGPA, pending RL course).
    const stagedResult = {
      cgpa: 8.28,
      savedAt: Date.now() - 60_000,
      semesters: [
        seed.attendanceResult.semesters[0],
        seed.attendanceResult.semesters[1],
        {
          sem: 3,
          sgpa: 0,
          courses: [
            { code: "24CST-302", title: "Computer Networks", credits: 4, grade: "A" },
            { code: "24CSP-305", title: "Competitive Coding-II", credits: 2, grade: "RL" },
            { code: "24SMT-341", title: "Probability and Statistics", credits: 3, grade: "" },
          ],
        },
      ],
    };
    await setStorage({ attendanceResult: stagedResult, resultReveal: { seenSem: 3, unsealingSem: 0, revealed: [], slipMode: "full", archivedPredictions: {} } });
    await wait(() => /1 of 3 graded/.test(document.querySelector("#view-marks")?.textContent || ""), "staged result render");
    const stagedText = document.querySelector("#view-marks").textContent;
    const stagedLatest = CuimsMarks.latestSemester(stagedResult);
    record(/SGPA estimated/.test(stagedText) && /Pending/.test(stagedText) && !/all cleared/i.test(stagedText), "result staged: provisional copy & no all cleared");
    record(CuimsResultView.slipPayload(stagedLatest, "full").kicker === "PROVISIONAL RESULT SLIP", "result staged: PROVISIONAL RESULT SLIP kicker");
    scanGlitches("st-moritz/marks-result-staged");

    // (b) Detained "E" / "F" reappear state (allPassed === false).
    const detainedResult = {
      cgpa: 7.45,
      savedAt: Date.now() - 60_000,
      semesters: [
        seed.attendanceResult.semesters[0],
        seed.attendanceResult.semesters[1],
        {
          sem: 3,
          sgpa: 5.56,
          courses: [
            { code: "24CST-302", title: "Computer Networks", credits: 4, grade: "A" },
            { code: "24CSP-305", title: "Competitive Coding-II", credits: 2, grade: "B" },
            { code: "24SMT-341", title: "Probability and Statistics", credits: 3, grade: "E" },
          ],
        },
      ],
    };
    await setStorage({ attendanceResult: detainedResult });
    await wait(() => /to reappear/.test(document.querySelector("#view-marks")?.textContent || ""), "detained result render");
    record(CuimsMarks.latestSemester(detainedResult).allPassed === false, "result detained E: allPassed === false");
    record(document.querySelector('#view-marks [data-slip-mode="cleared"]')?.textContent === "Status only", "result detained E: cleared slip labels Status only");
    scanGlitches("st-moritz/marks-result-detained");

    // Restore original result & calc state.
    await setStorage({ attendanceResult: seed.attendanceResult, resultReveal: seed.resultReveal, gpaCalc: seed.gpaCalc });
    await wait(() => /8\.89/.test(document.querySelector("#view-marks")?.textContent || ""), "restored result");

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

    // 5. Internals + GPA calculator caret, DOM identity, Start over, clear credits & restore state.
    document.querySelector('[data-marks-part="internals"]').click();
    await wait(() => document.querySelector("#view-marks .mk-hero"), "marks internals");
    scanGlitches("st-moritz/marks-internals");

    // Start from unedited state with lecture-plan prefilled credits to verify first edit + Start over + clearing.
    await setStorage({ gpaCalc: null, attendanceResult: { ...seed.attendanceResult, semesters: seed.attendanceResult.semesters.slice(0, 2) } });
    document.querySelector('[data-marks-part="gpa"]').click();
    await wait(() => document.querySelector("#gpa-r0-credits"), "marks gpa");
    const creditInput = document.querySelector("#gpa-r0-credits");
    const heroEl = document.querySelector("#view-marks .fc-hero");
    record(!document.querySelector("#view-marks [data-gpa-reset]"), "gpa: Start over hidden before first edit");
    creditInput.focus();
    creditInput.value = "3";
    creditInput.dispatchEvent(new Event("input", { bubbles: true }));
    await raf2();
    record(document.activeElement === creditInput, "gpa: typing keeps focus in field");
    record(document.querySelector("#view-marks .fc-hero") === heroEl, "gpa: patchGpa preserves .fc-hero DOM node identity");
    record(Boolean(document.querySelector("#view-marks [data-gpa-reset]")), "gpa: Start over appears after first edit");

    // Clearing a prefilled credit stays blank once edited: true.
    creditInput.value = "";
    creditInput.dispatchEvent(new Event("input", { bubbles: true }));
    await raf2();
    record(document.querySelector("#gpa-r0-credits")?.value === "", "gpa: cleared prefilled credit stays blank");
    scanGlitches("st-moritz/marks-gpa");

    // Restore seed.gpaCalc & seed.attendanceResult to prevent mid-audit state leak.
    await setStorage({ gpaCalc: seed.gpaCalc, attendanceResult: seed.attendanceResult });
    await raf2();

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
    document.querySelector("#phone-show").click();
    await wait(() => document.querySelector("#phone-qr svg"), "phone QR code");
    record(phoneLink.startsWith(`${PHONE_APP}#c=`) && !phoneLink.includes(savedLogin.uid || "-"), "settings: Send to phone makes a link");
    record((await CuimsPhone.decode(phoneLink)).snapshot.subjects.length === seed.attendanceSnapshot.subjects.length, "settings: the code holds every subject");
    scanGlitches("st-moritz/settings-phone");
    document.querySelector("#phone-show").click();
    record(document.querySelector("#phone-card").hidden && !phoneLink, "settings: Hide code takes it away");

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
      res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*", connection: "close" });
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
      // Explicitly emulate no-preference first so Chrome exercises running GPU-only
      // animations & themeMotion=false even on hosts with OS Reduce Motion enabled.
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
      await page.goto(`chrome-extension://${id}/popup.html`);
    }
    let auditTimer;
    const report = await Promise.race([
      done,
      new Promise((_, reject) => { auditTimer = setTimeout(() => reject(new Error(`${browserName} popup audit timed out after 75s`)), 75_000); }),
    ]).finally(() => clearTimeout(auditTimer));

    const checks = report.checks || [];
    const failures = report.failures || [];
    const errors = report.errors || [];

    // Save Firefox screenshots if returned; in Chrome verify prefers-reduced-motion: reduce & capture crisp shots.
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
        await page.click("#tab-forecast");
        await page.waitForSelector("#view-forecast .fc-hero");
        // Emulate OS prefers-reduced-motion: reduce while themeMotion is true.
        await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        const reduced = await page.evaluate(async () => {
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return {
            railAnim: getComputedStyle(document.querySelector(".rail"), "::before").animationName,
            heroAnim: getComputedStyle(document.querySelector("#view-forecast .fc-hero"), "::before").animationName,
            running: document.getAnimations().filter((a) => a.playState === "running").length,
          };
        });
        if (reduced.railAnim === "none" && reduced.heroAnim === "none" && reduced.running === 0) {
          checks.push("chrome prefers-reduced-motion: reduce stops all signature animations");
        } else {
          failures.push(`chrome prefers-reduced-motion: reduce expected 0 animations, got ${JSON.stringify(reduced)}`);
        }
        await page.emulateMediaFeatures([]);

        await page.click("#tab-marks");
        await page.waitForSelector("[data-marks-part='result']");
        await page.click("[data-marks-part='result']");
        await page.waitForSelector(".rs-hero");
        await page.screenshot({ path: path.join(shotDir, "popup-marks-result-st-moritz.png") });
      }
    }
    return { checks, failures, errors };
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    server.close();
    rmSync(temp, { recursive: true, force: true });
  }
}

// Concise realistic CUIMS Bootstrap 3 + fixed header/sidebar + centered .dvResult
// (the exact real CUIMS rule that caused centered-hero regressions).
const CUIMS_BASE_CSS = `
* { box-sizing: border-box; }
body { margin: 0; padding-top: 72px; font: 14px/1.42857 "Helvetica Neue", Helvetica, Arial, sans-serif; color: #333; background: #fff; }
#header { position: fixed; top: 0; left: 0; right: 0; height: 72px; z-index: 1000; display: flex; align-items: center; padding: 0 20px; background: #fff; border-bottom: 1px solid #ddd; }
#uims_sidebar { position: fixed; top: 72px; left: 0; bottom: 0; width: 240px; z-index: 900; padding: 12px; background: #f8f9fa; border-right: 1px solid #ddd; overflow-y: auto; }
#menu-content { list-style: none; margin: 0; padding: 0; }
#menu-content a { display: block; padding: 8px 10px; color: #333; text-decoration: none; }
.inner-wrapper, .main-content, body > form#form1 { margin-left: 240px; padding: 16px 24px; }
.row { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 12px; }
.table { width: 100%; border-collapse: collapse; background: #fff; }
.table th, .table td { padding: 8px 10px; border: 1px solid #ddd; }
.dvResult { text-align: center; }
.form-control { padding: 6px 10px; border: 1px solid #ccc; border-radius: 4px; background: #fff; color: #333; }
.btn { padding: 6px 12px; border: 1px solid #2e6da4; border-radius: 4px; background: #337ab7; color: #fff; cursor: pointer; }
@media (max-width: 768px) {
  #uims_sidebar { display: none; }
  .inner-wrapper, .main-content, body > form#form1 { margin-left: 0; padding: 12px; }
}
`;

const CUIMS_HEADER = `<header id="header"><a class="logo" href="/StudentHome.aspx">CUIMS</a></header>`;
const CUIMS_SIDEBAR = `<div id="uims_sidebar"><ul id="menu-content"><li><a class="a-uims-nav" href="/StudentHome.aspx">Home</a></li><li><a class="a-uims-nav" href="/frmMyTimeTable.aspx">My Time Table</a></li><li><a class="a-uims-nav" href="/frmStudentMarksView.aspx">Marks View</a></li><li><a class="a-uims-nav" href="/frmStudentDatesheet.aspx">Date Sheet</a></li><li><a class="a-uims-nav" href="/result.aspx">Result</a></li></ul></div>`;

function wrapCuimsPage(rawHtml) {
  let html = rawHtml;
  if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, `<style>${CUIMS_BASE_CSS}</style></head>`);
  else html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${CUIMS_BASE_CSS}</style></head><body>${html}</body></html>`;
  if (!/id="header"/i.test(html)) html = html.replace(/<body[^>]*>/i, (m) => `${m}${CUIMS_HEADER}`);
  if (!/id="uims_sidebar"/i.test(html)) html = html.replace(/<header id="header">[\s\S]*?<\/header>/i, (m) => `${m}${CUIMS_SIDEBAR}`);
  return html;
}

const TIMETABLE_FIXTURE = wrapCuimsPage(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My Time Table</title></head><body>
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
</table></div></body></html>`);

const DATESHEET_FIXTURE = (() => {
  const futureDate = (daysAhead) => {
    const d = new Date(Date.now() + daysAhead * 86_400_000);
    return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(d);
  };
  return wrapCuimsPage(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Date Sheet</title></head><body>
<div class="inner-wrapper"><div class="form_header">Date Sheet</div>
<div id="ContentPlaceHolder1_wucStudentDateSheet_upPnale">
<table class="table" id="ContentPlaceHolder1_wucStudentDateSheet_gvStudentDateSheet"><tbody>
  <tr><th>Exam Type</th><th>datesheettype</th><th>Course code</th><th>Course Name</th><th>UID</th><th>Exam Date</th><th>Exam Timing</th><th>Exam Venue</th><th>Mode OF Exam</th></tr>
  <tr><td>Regular</td><td>MST-2</td><td>24CST-302</td><td>COMPUTER NETWORKS</td><td>24BCS00000</td><td>${futureDate(3)}</td><td>12:30</td><td>B1-202</td><td>Offline</td></tr>
  <tr><td>Regular</td><td>MST-2</td><td>24SMT-341</td><td>PROBABILITY AND STATISTICS</td><td>24BCS00000</td><td>${futureDate(5)}</td><td>15:00</td><td>B1-304</td><td>Offline</td></tr>
</tbody></table>
</div></div></body></html>`);
})();

const HOME_FIXTURE = wrapCuimsPage(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Student Home</title></head><body>
<div class="inner-wrapper">
  <div id="short_links" class="row">
    <div class="shortLinks__item"><a href="/frmMyTimeTable.aspx"><h6>Time Table</h6></a></div>
    <div class="shortLinks__item"><a href="/frmStudentMarksView.aspx"><h6>Marks View</h6></a></div>
    <div class="shortLinks__item"><a href="/result.aspx"><h6>Result</h6></a></div>
    <div class="shortLinks__item"><a href="https://lms.cuchd.in"><h6>CU LMS</h6></a></div>
  </div>
  <div class="portlet" id="div-subject-details">
    <h3 class="portlet-caption">My Course &amp; Attendance</h3>
    <table class="table"><tbody>
      <tr><th>Course</th><th>Attendance %</th></tr>
      <tr><td>Computer Networks (24CST-302)</td><td>82.1</td></tr>
      <tr><td>Probability and Statistics (24SMT-341)</td><td>71.4</td></tr>
    </tbody></table>
  </div>
</div></body></html>`);

const LOGIN_FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>CUIMS Login</title><style>
body { margin: 0; font: 14px sans-serif; background: #fff; color: #333; padding: 40px; }
.login-box { max-width: 380px; margin: 0 auto; padding: 24px; border: 1px solid #ddd; border-radius: 8px; background: #fff; }
.login-box input { display: block; width: 100%; margin: 8px 0; padding: 8px; border: 1px solid #ccc; }
</style></head><body>
<form class="login-box" method="post" action="/Login.aspx">
  <h2>Sign in to CUIMS</h2>
  <input id="txtUserId" name="txtUserId" type="text" placeholder="UID" />
  <input id="txtPassword" name="txtPassword" type="password" placeholder="Password" />
  <button id="btnLogin" type="submit">Login</button>
</form></body></html>`;

const LMS_FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>My Courses</title></head><body>
<header id="page-header"></header><div id="region-main">
  <div class="mc-card" data-name="CONT_24CST-302 :: COMPUTER NETWORKS" data-url="https://lms.cuchd.in/course/view.php?id=101"></div>
  <div class="mc-card" data-name="24CST-302_24BCS_601A_ALL :: COMPUTER NETWORKS" data-url="https://lms.cuchd.in/course/view.php?id=102"></div>
  <div class="mc-card" data-name="CONT_24CSP-305 :: COMPETITIVE CODING-II" data-url="https://lms.cuchd.in/course/view.php?id=103"></div>
  <div class="mc-card" data-name="24CSP-305_24BCS_601A_ALL :: COMPETITIVE CODING-II" data-url="https://lms.cuchd.in/course/view.php?id=104"></div>
</div></body></html>`;

const LMS_COURSE_FIXTURE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Computer Networks</title><style>
body { margin: 0; font: 15px/1.5 system-ui, sans-serif; background: #fff; color: #222; }
#page-header { padding: 16px 24px; border-bottom: 1px solid #ddd; }
#region-main { max-width: 960px; margin: 20px auto; padding: 0 24px; }
.course-section { padding: 14px 16px; margin-bottom: 12px; border: 1px solid #ddd; border-radius: 8px; }
</style></head><body>
<header id="page-header"><h1>24CST-302 :: Computer Networks</h1></header>
<main id="region-main">
  <section class="course-section"><h2>Unit 1 · Physical &amp; Data Link Layer</h2><a href="https://lms.cuchd.in/mod/assign/view.php?id=101">Lab Worksheet 5</a></section>
  <section class="course-section"><h2>Unit 2 · Network Layer &amp; Routing</h2><a href="https://lms.cuchd.in/mod/quiz/view.php?id=102">Unit 2 Quiz</a></section>
</main></body></html>`;

async function scanPortalGlitches(page, tag, record, opts = {}) {
  const report = await page.evaluate((options) => {
    const out = [];
    const check = (ok, label, detail = "") => out.push({ ok: Boolean(ok), label, detail });

    // 1. Horizontal overflow.
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    check(overflow <= 2, "no horizontal overflow", `overflow=${overflow}`);

    // 2. No NaN / undefined / Infinity in our tidied components.
    for (const sel of [".cc-res", ".cc-mk", ".cc-tt", ".cc-ds"]) {
      const node = document.querySelector(sel);
      if (!node || getComputedStyle(node).display === "none") continue;
      const bad = (node.innerText || "").match(/\b(?:NaN|undefined|Infinity)\b/);
      check(!bad, `${sel} has no NaN/undefined/Infinity`, bad?.[0] || "");
    }

    // 3. Result hero geometry, balance, left alignment & grade-pill WCAG AA contrast.
    if (options.expectResult) {
      const hero = document.querySelector(".cc-res-hero");
      const cgpa = document.querySelector(".cc-res-cgpa");
      const sem = document.querySelector(".cc-res-sem");
      const side = document.querySelector(".cc-res-side");
      check(Boolean(hero && cgpa && sem), "result hero zones present");
      if (hero && cgpa && sem) {
        const cgpaAlign = getComputedStyle(cgpa).textAlign;
        const semAlign = getComputedStyle(sem).textAlign;
        check(cgpaAlign === "left" && semAlign === "left", "result hero keeps text-align:left under .dvResult{text-align:center}", `cgpa=${cgpaAlign} sem=${semAlign}`);

        if (options.expectedCgpa) {
          const primary = cgpa.querySelector(".cc-mk-big b")?.textContent?.trim() || "";
          check(primary === options.expectedCgpa, `CGPA is primary .cc-mk-big figure (${options.expectedCgpa})`, `got="${primary}"`);
        }

        const heroRect = hero.getBoundingClientRect();
        const cgpaRect = cgpa.getBoundingClientRect();
        const semRect = sem.getBoundingClientRect();
        if (window.innerWidth >= 1000) {
          const zones = options.expectBars && side ? [cgpaRect, semRect, side.getBoundingClientRect()] : [cgpaRect, semRect];
          const sameRow = zones.every((r) => Math.abs(r.top - zones[0].top) < 24);
          let noOverlap = true;
          let maxGapRatio = 0;
          for (let i = 0; i < zones.length - 1; i += 1) {
            if (zones[i].right > zones[i + 1].left + 2) noOverlap = false;
            const gap = Math.max(0, zones[i + 1].left - zones[i].right);
            maxGapRatio = Math.max(maxGapRatio, heroRect.width > 0 ? gap / heroRect.width : 0);
          }
          const minWidthRatio = Math.min(...zones.map((r) => (heroRect.width > 0 ? r.width / heroRect.width : 0)));
          check(sameRow && noOverlap && maxGapRatio <= 0.6 && minWidthRatio >= 0.14, "result hero zones balanced side-by-side", `sameRow=${sameRow} noOverlap=${noOverlap} maxGap=${maxGapRatio.toFixed(2)} minW=${minWidthRatio.toFixed(2)}`);

          if (options.expectBars) {
            const bars = [...document.querySelectorAll(".cc-res-bars li .cc-res-bar")];
            const allNonZero = bars.length >= 2 && bars.every((b) => {
              const r = b.getBoundingClientRect();
              return r.height > 4 && r.width > 4;
            });
            check(allNonZero, "result SGPA bars have non-zero heights", `count=${bars.length}`);
          } else {
            check(!side && !hero.classList.contains("has-bars"), "single-semester result uses 2-zone hero without bars");
          }
        } else if (window.innerWidth <= 700) {
          check(semRect.top >= cgpaRect.bottom - 2, "narrow viewport stacks .cc-res-hero zones vertically", `cgpaBottom=${Math.round(cgpaRect.bottom)} semTop=${Math.round(semRect.top)}`);
        }

        // WCAG AA contrast (>= 4.5) on every visible grade pill.
        const parseRgba = (str) => {
          const m = String(str || "").match(/[\d.]+/g);
          if (!m || m.length < 3) return { rgb: [0, 0, 0], a: 0 };
          return { rgb: [Number(m[0]), Number(m[1]), Number(m[2])], a: m.length >= 4 ? Number(m[3]) : 1 };
        };
        const lum = (rgb) => rgb
          .map((v) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          })
          .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const compositeBg = (el) => {
          const chain = [];
          for (let cur = el; cur; cur = cur.parentElement) chain.push(cur);
          let bg = [255, 255, 255];
          for (const node of chain.reverse()) {
            const c = parseRgba(getComputedStyle(node).backgroundColor);
            if (c.a > 0) bg = bg.map((v, i) => v * (1 - c.a) + c.rgb[i] * c.a);
          }
          return bg;
        };
        const pills = [...document.querySelectorAll("td.cc-grade-cell > span")];
        if (pills.length) {
          let minRatio = Infinity;
          let worst = "";
          for (const pill of pills) {
            const fg = parseRgba(getComputedStyle(pill).color).rgb;
            const bg = compositeBg(pill);
            const l1 = lum(fg);
            const l2 = lum(bg);
            const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            if (ratio < minRatio) {
              minRatio = ratio;
              worst = `${pill.textContent.trim()}=${ratio.toFixed(2)}`;
            }
          }
          check(minRatio >= 4.5, "result grade pills meet WCAG AA contrast (>= 4.5)", `min=${minRatio.toFixed(2)} (${worst})`);
        }
      }
    }

    // 4. Overlay-collision check: visible interactive controls in viewport must not be blocked by fixed overlays.
    const controls = [...document.querySelectorAll('select, button, input:not([type="hidden"]), a[href]')]
      .filter((el) => {
        if (el.closest("#header, #uims_sidebar") || el.hidden || el.disabled) return false;
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
        const r = el.getBoundingClientRect();
        return r.width >= 10 && r.height >= 10 && r.top >= 76 && r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight - 4;
      })
      .slice(0, 12);
    let blocked = "";
    for (const ctrl of controls) {
      const r = ctrl.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const top = document.elementsFromPoint(cx, cy)[0];
      if (top && top !== ctrl && !ctrl.contains(top) && !top.contains(ctrl)) {
        blocked = `${ctrl.tagName.toLowerCase()}#${ctrl.id || ctrl.className} covered by ${top.tagName.toLowerCase()}#${top.id || top.className}`;
        break;
      }
    }
    check(!blocked, "interactive controls unblocked by fixed overlays", blocked);

    return out;
  }, opts);

  for (const item of report) record(item.ok, `${tag}: ${item.label}`, item.detail);
}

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

  const rawResultHtml = readFileSync(path.join(ROOT, "tests/fixtures/cuims/result.html"), "utf8");
  const resultHtml = wrapCuimsPage(rawResultHtml);

  // Staged/partial result: SGPA : 0.00, stale prior lblCGPA (7.78), pending RL & blank, detained E.
  const stagedResultHtml = wrapCuimsPage(
    rawResultHtml
      .replace("8.28</span>", "7.78</span>")
      .replace("SGPA : 8.78", "SGPA : 0.00")
      .replace(">A+</span>", ">RL</span>")
      .replace(">B+</span>", ">E</span>")
      .replace(">Qualified</span>", "></span>"),
  );

  // Single-semester result: Sem 1 only -> 2-zone hero without .has-bars.
  const singleResultHtml = wrapCuimsPage(
    rawResultHtml
      .replace("8.28</span>", "7.78</span>")
      .replace(/<tr><td>\s*<div id="ContentPlaceHolder1_wucResult1_dlResult_div_sticky_0"[\s\S]*?<\/tbody><\/table><\/div>\s*<\/td><\/tr>/, ""),
  );

  const rawMarksHtml = readFileSync(path.join(ROOT, "tests/fixtures/cuims/marks-current.html"), "utf8");
  // On live CUIMS, jQuery UI decorates #accordion headers with .ui-accordion-header.
  const marksHtml = wrapCuimsPage(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Marks View</title></head><body><div class="inner-wrapper">${rawMarksHtml.replace(/<h3>/gi, '<h3 class="ui-accordion-header">')}</div></body></html>`);

  const fixtures = {
    "/result.aspx": resultHtml,
    "/result.aspx?case=staged": stagedResultHtml,
    "/result.aspx?case=single": singleResultHtml,
    "/frmStudentMarksView.aspx": marksHtml,
    "/frmMyTimeTable.aspx": TIMETABLE_FIXTURE,
    "/frmStudentDatesheet.aspx": DATESHEET_FIXTURE,
    "/StudentHome.aspx": HOME_FIXTURE,
    "/": LOGIN_FIXTURE,
    "/my/courses.php": LMS_FIXTURE,
    "/course/view.php": LMS_COURSE_FIXTURE,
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
        const key = `${url.pathname}${url.search}`;
        if ((url.origin === "https://students.cuchd.in" || url.origin === "https://lms.cuchd.in") && (fixtures[key] || fixtures[url.pathname])) {
          await req.respond({ status: 200, contentType: "text/html; charset=utf-8", body: fixtures[key] || fixtures[url.pathname] });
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

    // Seed theme on first portal load.
    await page.goto("https://students.cuchd.in/result.aspx", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });

    const themeSpecs = [
      ["clear", ""],
      ["st-moritz", "alpine"],
      ["nutcracker", "nutcracker"],
      ["last-bench", "chalk"],
      ["founders-black", "black"],
      ["tokyo-night", ""],
    ];

    for (const [themeId, sig] of themeSpecs) {
      await setExt({ theme: themeId, themeCuims: true, cuimsTidy: true, lmsClear: true, themeMotion: true });

      // 1. Standard 2-sem Result page + full geometry/balance/contrast/overlay checks.
      await page.goto("https://students.cuchd.in/result.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });
      await page.waitForFunction((expected) => (document.documentElement.dataset.ccSignature || "") === expected, { timeout: 8_000 }, sig);
      const resCheck = await page.evaluate(() => ({
        hero: document.querySelector(".cc-res-hero")?.textContent || "",
        targets: document.querySelectorAll(".cc-res-targets li").length,
        gradeCells: document.querySelectorAll("td.cc-grade-cell").length,
      }));
      record(resCheck.hero.includes("8.78") && resCheck.targets === 4 && resCheck.gradeCells >= 4, `portal result (${themeId}): hero, targets & grade cells`);
      await scanPortalGlitches(page, `portal result (${themeId})`, record, { expectResult: true, expectBars: true, expectedCgpa: "8.28" });
      if (sig === "alpine" || sig === "nutcracker") await page.screenshot({ path: path.join(shotDir, `portal-result-${themeId}.png`) });

      // 2. Marks View.
      await page.goto("https://students.cuchd.in/frmStudentMarksView.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-mk-hero", { timeout: 10_000 });
      const mkTiles = await page.$$eval(".cc-mk-subject", (nodes) => nodes.length);
      record(mkTiles >= 4, `portal marks (${themeId}): summary hero + ${mkTiles} tiles`);
      await scanPortalGlitches(page, `portal marks (${themeId})`, record);
      if (themeId === "nutcracker") await page.screenshot({ path: path.join(shotDir, `portal-marks-${themeId}.png`) });

      // 3. My Time Table.
      await page.goto("https://students.cuchd.in/frmMyTimeTable.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-tt-grid", { timeout: 10_000 });
      const ttCards = await page.$$eval(".cc-class", (nodes) => nodes.length);
      record(ttCards >= 3, `portal timetable (${themeId}): ${ttCards} classes rendered`);
      await scanPortalGlitches(page, `portal timetable (${themeId})`, record);

      // 4. LMS Courses.
      await page.goto("https://lms.cuchd.in/my/courses.php", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-course-list", { timeout: 10_000 });
      const lmsState = await page.evaluate(() => ({
        rows: document.querySelectorAll(".cc-course-row").length,
        sig: document.documentElement.dataset.ccSignature || "",
      }));
      record(lmsState.rows === 2 && lmsState.sig === sig, `portal LMS (${themeId}): paired rows & signature`, JSON.stringify(lmsState));
      if (themeId === "st-moritz") await page.screenshot({ path: path.join(shotDir, `portal-lms-${themeId}.png`) });
    }

    // Expanded portal fixtures across representative light & dark signature themes.
    for (const [themeId, sig] of [["st-moritz", "alpine"], ["founders-black", "black"]]) {
      await setExt({ theme: themeId, themeCuims: true, cuimsTidy: true, lmsClear: true, themeMotion: true });

      // Staged/partial result.aspx.
      await page.goto("https://students.cuchd.in/result.aspx?case=staged", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });
      const stagedInfo = await page.evaluate(() => ({
        label: document.querySelector(".cc-res-cgpa .cc-mk-label")?.textContent || "",
        semText: document.querySelector(".cc-res-sem")?.textContent || "",
      }));
      record(/Provisional CGPA/i.test(stagedInfo.label) && /pending/.test(stagedInfo.semText) && /reappear/.test(stagedInfo.semText), `portal staged result (${themeId}): provisional CGPA, pending & reappear`, JSON.stringify(stagedInfo));
      await scanPortalGlitches(page, `portal staged result (${themeId})`, record, { expectResult: true, expectBars: true });

      // Single-semester result.aspx (2-zone hero, no bars).
      await page.goto("https://students.cuchd.in/result.aspx?case=single", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });
      await scanPortalGlitches(page, `portal single-sem result (${themeId})`, record, { expectResult: true, expectBars: false, expectedCgpa: "7.78" });

      // Date Sheet.
      await page.goto("https://students.cuchd.in/frmStudentDatesheet.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".cc-ds-exam", { timeout: 10_000 });
      const dsExams = await page.$$eval(".cc-ds-exam", (nodes) => nodes.length);
      record(dsExams === 2, `portal datesheet (${themeId}): ${dsExams} upcoming exams rendered`);
      await scanPortalGlitches(page, `portal datesheet (${themeId})`, record);

      // StudentHome.
      await page.goto("https://students.cuchd.in/StudentHome.aspx", { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#div-subject-details td.cc-att-pct", { timeout: 10_000 });
      const homePct = await page.evaluate(() => ({
        ok: document.querySelectorAll("#div-subject-details td.is-ok").length,
        low: document.querySelectorAll("#div-subject-details td.is-low").length,
      }));
      record(homePct.ok === 1 && homePct.low === 1, `portal StudentHome (${themeId}): attendance tones applied`, JSON.stringify(homePct));
      await scanPortalGlitches(page, `portal StudentHome (${themeId})`, record);

      // Login page /.
      await page.goto("https://students.cuchd.in/", { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#txtUserId", { timeout: 10_000 });
      const loginOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      record(loginOverflow <= 2, `portal login (${themeId}): clean layout, no overflow`, `overflow=${loginOverflow}`);

      // LMS /course/view.php.
      await page.goto("https://lms.cuchd.in/course/view.php?id=101", { waitUntil: "domcontentloaded" });
      await page.waitForFunction((expected) => (document.documentElement.dataset.ccSignature || "") === expected, { timeout: 8_000 }, sig);
      const courseOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      record(courseOverflow <= 2, `portal LMS course view (${themeId}): signature applied & no overflow`, `overflow=${courseOverflow}`);
    }

    // Responsive 640px narrow viewport pass on result.aspx and Timetable.
    await page.setViewport({ width: 640, height: 820, deviceScaleFactor: 2 });
    await setExt({ theme: "st-moritz", themeCuims: true, cuimsTidy: true });
    await page.goto("https://students.cuchd.in/result.aspx", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".cc-res-hero", { timeout: 10_000 });
    await scanPortalGlitches(page, "portal result responsive-640 (st-moritz)", record, { expectResult: true, expectBars: true, expectedCgpa: "8.28" });

    await page.goto("https://students.cuchd.in/frmMyTimeTable.aspx", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".cc-tt-grid", { timeout: 10_000 });
    await scanPortalGlitches(page, "portal timetable responsive-640 (st-moritz)", record);
    await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 2 });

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
