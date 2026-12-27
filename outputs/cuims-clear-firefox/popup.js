// Switches save the moment they change. The saved login is the only thing
// with an explicit Save, since a half-typed password should never be stored.
const SWITCH_DEFAULTS = {
  autoAdvanceUid: true,
  autoSolveCaptcha: true,
  autoSubmitLogin: true,
  blockEvents: true,
  blockFeedback: true,
  lmsClear: true,
  themeCuims: true,
  themeMotion: true,
  cuimsTidy: true,
  badgeUnderGoal: true,
};

const ATTENDANCE_KEYS = [
  "gpaCalc",
  "attendanceCourseInfo",
  "attendanceSnapshot",
  "attendanceTimetable",
  "attendanceStatus",
  "attendanceAuto",
  "attendanceMeta",
  "attendanceLastBad",
  "attendanceBackoffUntil",
  "attendanceFailStreak",
  "attendanceLastAttemptAt",
  "sessionAlive",
  "sessionCheckedAt",
  "attendanceLeaves",
  "attendanceCourses",
  "attendancePlan",
  "attendanceHistory",
  "attendanceDateSheet",
  "attendanceExamMarks",
  "marksWantedAt",
  "attendanceResult",
  "resultWantedAt",
  "resultReveal",
  "lmsDeadlines",
  "attendanceOwner",
  "seenBaseline",
  "timeCapsule",
  "forecastEnd",
  "dlLastCategory",
  "loginGuard",
];
// Opening Attendance or Forecast reads CUIMS by itself, once per popup, when
// the last read is this old. A read is the cookie-less report calls, which
// CUIMS answers freely; any page it needs is spaced by the background.
const STALE_MS = 2 * 60 * 1000;
// Refresh comes back this long after the last read (the background's
// MANUAL_GAP_MS), or when CUIMS's own pushback ends.
const REFRESH_GAP_MS = 30 * 1000;
const TAB_LIMIT_PAUSE_MS = 15 * 60 * 1000;
const GPA_SAVE_DEBOUNCE_MS = 120;
// The tabs drawn from the background's reads.
const DATA_VIEWS = new Set(["attendance", "forecast", "marks"]);
// The Marks tab asks for Marks View once when its last read is this old.
const MARKS_STALE_MS = 12 * 60 * 60 * 1000;
let autoRead = false;
// With no timetable saved, the background says when it can read one
// (snapshot.timetableDueAt, a minute after the attendance page); the popup
// reads again then, once, if it is still open or opened later.
const TIMETABLE_WAIT_MAX_MS = 10 * 60 * 1000;
let timetableRead = false;
let timetableTimer;
const SITE_ORIGINS = ["https://students.cuchd.in/*", "https://lms.cuchd.in/*"];
const CONFIRM_MS = 4000;

const form = document.querySelector("#settings-form");
const uid = document.querySelector("#uid");
const password = document.querySelector("#password");
const saveButton = document.querySelector("#save-button");
const dirtyNote = document.querySelector("#dirty-note");
const status = document.querySelector("#status");
const togglePassword = document.querySelector("#toggle-password");
const clearLogin = document.querySelector("#clear-login");
const loginDot = document.querySelector("#login-dot");
const marksDot = document.querySelector("#marks-dot");
const summaryList = document.querySelector("#summary-list");
const viewport = document.querySelector("#views");
const switches = [...document.querySelectorAll('input[role="switch"][data-key]')];

// Rail order: what a student checks daily first, setup after.
const tabs = {
  attendance: document.querySelector("#tab-attendance"),
  forecast: document.querySelector("#tab-forecast"),
  marks: document.querySelector("#tab-marks"),
  due: document.querySelector("#tab-due"),
  login: document.querySelector("#tab-login"),
  theme: document.querySelector("#tab-theme"),
  settings: document.querySelector("#tab-settings"),
  club: document.querySelector("#tab-club"),
};
const views = {
  attendance: document.querySelector("#view-attendance"),
  forecast: document.querySelector("#view-forecast"),
  marks: document.querySelector("#view-marks"),
  due: document.querySelector("#view-due"),
  login: document.querySelector("#view-login"),
  theme: document.querySelector("#view-theme"),
  settings: document.querySelector("#view-settings"),
  club: document.querySelector("#view-club"),
};


const accessBanner = document.querySelector("#access-banner");
const rateNudge = document.querySelector("#rate-nudge");
document.querySelector("#version").textContent = `v${chrome.runtime.getManifest().version}`;

let statusTimer;
let confirmTimer;
let repaintTimer;
let paintDataRaf = 0;
let gpaSaveTimer = 0;
let gpaSaveDirty = false;
let currentView = "";
let settings = { ...SWITCH_DEFAULTS };
let savedLogin = { uid: "", password: "" };
let attendance = { snapshot: null, status: null, error: "", code: "", history: null, pagesPausedUntil: 0, pagesPausedAt: 0, tabLimitedAt: 0, tabMenuOkAt: 0 };
// The student's goal and last day of classes are preferences; planned skips
// are "<day>|<class>" keys, dropped once their day has passed.
let prefs = { goal: "standard", plan: [], end: "", calendar: "auto" };
// Which day the planner shows and which subject is open, for this popup only.
let lastForecast = null;
let lastForecastKey = null;
let forecastUi = { day: "", expanded: "", calendar: { open: false, month: "", focus: "" } };
// Marks View as the background keeps it (attendanceExamMarks), when the
// student last asked for it, and the Aptitude & Soft Skills switch.
let marks = { saved: null, wantedAt: 0, includeSkills: true };
// The Result page as the background keeps it (attendanceResult), and when
// the Marks tab last asked for it.
let grades = { saved: null, wantedAt: 0 };
// Result reveal state (unseal progress, slip privacy mode, archived predictions).
let resultReveal = { seenSem: 0, unsealingSem: 0, revealed: [], slipMode: "full", archivedPredictions: {} };
// Internals, Result or GPA calculator, remembered (marksPart); what the
// calculator holds as typed (gpaCalc, gpa-view.js).
let marksUi = { session: "", part: "internals" };
let gpaCalc = { rows: [], past: [], target: "", edited: false };
// My Courses as its page handed it over, with each lecture plan read there
// (attendanceCourseInfo, my-courses.js).
let courseInfo = null;
let autoMarksRead = false;
// The leave applications the background keeps (attendanceLeaves), and the
// "Since you last looked" baselines: the one this popup compares against
// (found on opening, or the last Got it) and the one saved for next time.
let leavesSaved = null;
let seen = { shown: null, stored: null, suspects: [], codes: {} };
// "", "ask" or "confirm", decided once per popup open (rate-nudge.js).
let rateShow = "";

function todayKey() {
  return CuimsAttendance.campusParts(new Date()).key;
}

function plannedSkips() {
  const today = todayKey();
  return prefs.plan.filter((key) => String(key).slice(0, 10) >= today);
}

// 0.9.5 kept one day's skips as { day, skips: ["<class>"] }.
function readPlan(stored) {
  if (Array.isArray(stored?.keys)) return stored.keys.map(String);
  if (stored?.day && Array.isArray(stored.skips)) return stored.skips.map((key) => `${stored.day}|${key}`);
  return [];
}

function savePlan(keys) {
  prefs.plan = [...new Set(keys)];
  chrome.storage.local.set({ attendancePlan: { v: 2, keys: prefs.plan } });
}

function showStatus(message) {
  window.clearTimeout(statusTimer);
  status.textContent = message;
  status.classList?.add("is-shown");
  statusTimer = window.setTimeout(() => {
    status.classList?.remove("is-shown");
    status.textContent = "";
  }, Math.min(5000, 1800 + String(message).length * 30));
}

function hasLogin() {
  return Boolean(savedLogin.uid && savedLogin.password);
}

// ---- saved login ----

function loginDirty() {
  return uid.value.trim() !== savedLogin.uid || password.value !== savedLogin.password;
}

function syncLoginState() {
  const dirty = loginDirty();
  saveButton.disabled = !dirty;
  dirtyNote.textContent = dirty ? "Unsaved changes" : "";
  // Saving only the UID is a supported setup (the student types the
  // password), so the dot asks for a UID, not for both.
  loginDot.hidden = Boolean(savedLogin.uid);
}

uid.addEventListener("input", syncLoginState);
password.addEventListener("input", syncLoginState);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!loginDirty()) return;
  const next = { uid: uid.value.trim(), password: password.value };
  chrome.storage.local.set(next, () => {
    savedLogin = next;
    uid.value = next.uid;
    syncLoginState();
    showStatus("Login saved");
    paintData();
  });
});

togglePassword.addEventListener("click", () => {
  const isHidden = password.type === "password";
  password.type = isHidden ? "text" : "password";
  togglePassword.textContent = isHidden ? "Hide" : "Show";
  togglePassword.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
});

function resetClearButton() {
  window.clearTimeout(confirmTimer);
  clearLogin.classList?.remove("is-confirming");
  clearLogin.textContent = "Clear login";
}

// Clearing removes the password and every attendance read, so the first
// press only asks.
clearLogin.addEventListener("click", () => {
  if (!clearLogin.classList?.contains("is-confirming")) {
    clearLogin.classList?.add("is-confirming");
    clearLogin.textContent = "Press again to clear";
    confirmTimer = window.setTimeout(resetClearButton, CONFIRM_MS);
    return;
  }
  resetClearButton();
  cancelGpaSave();
  chrome.storage.local.remove(["uid", "password", ...ATTENDANCE_KEYS], () => {
    attendance = { snapshot: null, status: null, error: "", code: "", history: null, pagesPausedUntil: 0, pagesPausedAt: 0, tabLimitedAt: 0, tabMenuOkAt: 0 };
    leavesSaved = null;
    marks = { ...marks, saved: null, wantedAt: 0 };
    grades = { saved: null, wantedAt: 0 };
    resultReveal = normalizeReveal(null);
    gpaCalc = { rows: [], past: [], target: "", edited: false };
    courseInfo = null;
    deadlines = null;
    seen = { shown: null, stored: null, suspects: [], codes: {} };
    prefs.plan = [];
    prefs.end = "";
    lastForecast = null;
    lastForecastKey = null;
    forecastUi.day = "";
    savedLogin = { uid: "", password: "" };
    uid.value = "";
    password.value = "";
    password.type = "password";
    togglePassword.textContent = "Show";
    togglePassword.setAttribute("aria-label", "Show password");
    syncLoginState();
    paintMarksDot();
    paintData();
    showStatus("Saved login and attendance cleared");
    uid.focus();
  });
});
clearLogin.addEventListener("blur", resetClearButton);

// ---- switches ----

// What the login page will do, in words, on the Login tab.
function renderSummary() {
  if (!summaryList) return;
  const quiet = settings.blockEvents && settings.blockFeedback
    ? "Hides event and feedback dialogs"
    : settings.blockEvents
      ? "Hides event dialogs"
      : settings.blockFeedback
        ? "Hides feedback dialogs"
        : "";
  const rows = [
    [settings.autoAdvanceUid, "Moves past the UID step", "Stops at the UID step"],
    [settings.autoSolveCaptcha, "Solves the CAPTCHA on-device", "Leaves the CAPTCHA to you"],
    [settings.autoSolveCaptcha && settings.autoSubmitLogin, "Presses Login, up to three tries", "Leaves Login to you"],
    [Boolean(quiet), quiet, "Shows event and feedback dialogs"],
  ];
  summaryList.replaceChildren(
    ...rows.map(([on, yes, no]) => {
      const item = document.createElement("li");
      const glyph = document.createElement("span");
      const text = document.createElement("span");
      if (on) item.className = "is-on";
      glyph.className = "glyph";
      glyph.setAttribute("aria-hidden", "true");
      glyph.textContent = on ? "✓" : "–";
      text.textContent = on ? yes : no;
      item.append(glyph, text);
      return item;
    }),
  );
}

// Auto-submit presses Login with the solver's read, so it needs the solver.
function syncDependents() {
  const submit = switches.find((input) => input.dataset.key === "autoSubmitLogin");
  if (!submit) return;
  const off = !settings.autoSolveCaptcha;
  // Shown as it acts (off) while unavailable; the stored choice comes back
  // with the solver.
  submit.disabled = off;
  submit.checked = !off && settings.autoSubmitLogin !== false;
  submit.closest?.(".switch-row")?.classList.toggle("is-disabled", off);
  const note = document.querySelector("#auto-submit-note");
  if (note) note.textContent = off ? "Needs Solve CAPTCHA turned on" : "Presses Login for you, up to three tries";
}

function paintSwitches() {
  for (const input of switches) input.checked = settings[input.dataset.key] !== false;
  syncDependents();
  renderSummary();
}

function switchName(input) {
  return input.closest?.(".switch-row")?.querySelector("strong")?.textContent.trim() || "Setting";
}

function applyThemeMotion(on) {
  const enabled = on !== false;
  CuimsThemes.mirrorMotion?.(enabled);
  CuimsThemes.applyMotionToPopup?.(document, enabled);
}

for (const input of switches) {
  input.addEventListener("change", () => {
    const key = input.dataset.key;
    settings[key] = input.checked;
    if (key === "themeMotion") applyThemeMotion(input.checked);
    syncDependents();
    renderSummary();
    chrome.storage.local.set({ [key]: input.checked }, () => showStatus(`${switchName(input)}: ${input.checked ? "on" : "off"}`));
  });
}

// ---- opening CUIMS and LMS ----

async function activeTabId() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab?.id || 0;
  } catch {
    return 0;
  }
}

// The browser may have stopped the background, or be starting it again; a
// second try reaches the fresh one. `done` gets null when both failed.
function askBackground(message, done, tries = 2) {
  chrome.runtime.sendMessage(message, (response) => {
    if (chrome.runtime.lastError && tries > 1) {
      setTimeout(() => askBackground(message, done, tries - 1), 400);
      return;
    }
    done(chrome.runtime.lastError ? null : response);
  });
}

// Without the background the tab still opens: CUIMS's own page signs in (the
// content script fills it), and its LMS link is clicked by lms-launch.js.
const OPEN_DIRECT = {
  "cuims-clear:open-cuims": "https://students.cuchd.in/StudentHome.aspx",
  "cuims-clear:launch-lms": "https://students.cuchd.in/StudentHome.aspx#cuims-clear-lms",
};

async function openDirect(type) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.create({ url: OPEN_DIRECT[type], active: true, ...(tab?.index >= 0 ? { index: tab.index + 1 } : {}) });
    return true;
  } catch {
    return false;
  }
}

// The background signs in first when the session has ended, and opens LMS
// without showing CUIMS.
function bindOpenLink(link, type, busyLabel) {
  link?.addEventListener("click", async (event) => {
    event.preventDefault();
    if (link.getAttribute("aria-busy") === "true") return;
    link.setAttribute("aria-busy", "true");
    const label = link.querySelector("span");
    const idle = label?.textContent;
    if (label) label.textContent = busyLabel;
    askBackground({ type, tabId: await activeTabId() }, async (response) => {
      if (!response && (await openDirect(type))) {
        window.close();
        return;
      }
      if (!response || response.error) {
        link.removeAttribute("aria-busy");
        if (label) label.textContent = idle;
        showStatus(response?.error || (type === "cuims-clear:launch-lms" ? "Could not open LMS. Try again." : "Could not open CUIMS. Try again."));
        return;
      }
      window.close();
    });
  });
}

bindOpenLink(document.querySelector(".cuims-open-link"), "cuims-clear:open-cuims", "Opening…");
bindOpenLink(document.querySelector(".lms-open-link"), "cuims-clear:launch-lms", "Opening LMS…");

// ---- diagnostics ----

// The local request log (attendance-daemon.js, content.js) and the clocks
// that decide when the background may load a CUIMS page, as text the student
// can paste into a report. Paths and times only: no UID, password, report ids
// or attendance.
const copyDiagnostics = document.querySelector("#copy-diagnostics");
let diagTimer;

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {}
    area.remove();
    return copied;
  }
}

// Pages CUIMS served in a shape the parsers did not know: ids only.
function shapeReport(shapes) {
  const time = (value) => (Number(value) > 0 ? new Date(Number(value)).toISOString() : "");
  return Object.fromEntries(Object.entries(shapes && typeof shapes === "object" ? shapes : {}).map(([kind, entry]) => [kind, { okAt: time(entry?.okAt), badAt: time(entry?.badAt), ...(entry?.fingerprint ? { fingerprint: entry.fingerprint } : {}) }]));
}

copyDiagnostics?.addEventListener("click", () => {
  const clocks = ["pagesPausedUntil", "pagesPausedAt", "tabLimitedAt", "tabMenuOkAt", "tabPageAt", "attendancePageAt", "sessionCheckedAt", "attendanceBackoffUntil", "attendanceLastAttemptAt", "bgSignInOkAt"];
  chrome.storage.local.get({ cuimsJournal: [], cuimsPageShapes: {}, pagesPauseStreak: 0, sessionAlive: false, attendanceFailStreak: 0, attendanceStatus: null, ...Object.fromEntries(clocks.map((key) => [key, 0])) }, async (stored) => {
    const time = (value) => (Number(value) > 0 ? new Date(Number(value)).toISOString() : "");
    const report = {
      version: chrome.runtime.getManifest().version,
      browser: navigator.userAgent,
      copiedAt: new Date().toISOString(),
      state: {
        ...Object.fromEntries(clocks.map((key) => [key, time(stored[key])])),
        pagesPauseStreak: stored.pagesPauseStreak,
        sessionAlive: stored.sessionAlive,
        failStreak: stored.attendanceFailStreak,
        status: stored.attendanceStatus?.code || "",
      },
      pages: shapeReport(stored.cuimsPageShapes),
      log: (Array.isArray(stored.cuimsJournal) ? stored.cuimsJournal : []).map((entry) => ({ ...entry, at: time(entry.at) })),
    };
    const copied = await copyText(JSON.stringify(report, null, 1));
    copyDiagnostics.textContent = copied ? "Copied" : "Could not copy";
    window.clearTimeout(diagTimer);
    diagTimer = window.setTimeout(() => (copyDiagnostics.textContent = "Copy"), 2500);
  });
});

// ---- attendance ----

function cssEscape(value) {
  const text = String(value ?? "");
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(text) : text.replace(/["\\]/g, "\\$&");
}

// The attendance view is redrawn from scratch (every 30 s, and on every
// background update), so keyboard focus is carried over by what it points at.
function focusKey(node, view = views.attendance) {
  if (!node || node === view || !view.contains?.(node)) return "";
  if (node.id) return `#${cssEscape(node.id)}`;
  for (const name of ["marksPart", "gpaAdd", "gpaPastAdd", "gpaReset", "insightsCopy", "resultRefresh", "resultUnseal", "resultFlip", "resultNextSem", "slipMode", "slipAction", "deadlinesRefresh", "deadlinesIcs", "marksSession", "marksRefresh", "marksSkills", "planKey", "planDay", "planClear", "planWhole", "goal", "goto", "subject", "endStep", "endReset", "calToggle", "calDay", "calMonth", "calClose", "action", "chart"]) {
    const value = node.dataset?.[name];
    if (value != null && name in (node.dataset || {})) return `[data-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${cssEscape(value)}"]`;
  }
  return "";
}

// A control redrawn disabled (Refresh while refreshing) cannot hold focus;
// its key is kept and focus goes back to it once it is enabled again.
let carriedFocus = "";
let refreshReadyTimer;

// When the wait between refreshes ends, Refresh comes back on its own,
// without a request.
function scheduleRefreshReady() {
  window.clearTimeout(refreshReadyTimer);
  const remaining = Number(attendance.nextRefreshAt || 0) - Date.now();
  if (remaining > 0 && DATA_VIEWS.has(currentView)) refreshReadyTimer = window.setTimeout(paintData, remaining);
  scheduleTimetableRead();
}

function scheduleTimetableRead() {
  window.clearTimeout(timetableTimer);
  const snapshot = attendance.snapshot;
  const dueAt = Number(snapshot?.timetableDueAt || 0);
  if (timetableRead || !dueAt || snapshot.slots?.length || readWorking()) return;
  if (currentView !== "attendance" && currentView !== "forecast") return;
  const wait = Math.max(dueAt + 1000, Number(attendance.nextRefreshAt || 0)) - Date.now();
  if (wait > TIMETABLE_WAIT_MAX_MS) return;
  timetableTimer = window.setTimeout(() => {
    if (timetableRead || readWorking()) return;
    timetableRead = true;
    fetchAttendance();
  }, Math.max(0, wait));
}

function activePagesPauseUntil() {
  const pausedAt = Number(attendance.pagesPausedAt || 0);
  const tabLimitedAt = Number(attendance.tabLimitedAt || 0);
  const tabMenuOkAt = Number(attendance.tabMenuOkAt || 0);
  const pausedUntil = Number(attendance.pagesPausedUntil || 0);
  const refusedAt = Math.max(pausedAt, tabLimitedAt);
  if (tabMenuOkAt > refusedAt) return 0;
  const tabEnd = tabLimitedAt > 0 ? tabLimitedAt + TAB_LIMIT_PAUSE_MS : 0;
  const until = Math.max(pausedUntil, tabEnd);
  return until > Date.now() ? until : 0;
}

function refreshAt(lastAttemptAt, backoffUntil) {
  const base = Math.max(Number(lastAttemptAt || 0) + REFRESH_GAP_MS, Number(backoffUntil || 0));
  const code = attendance.code || attendance.status?.code || "";
  if (code === "page-limit") return Math.max(base, activePagesPauseUntil());
  return base;
}

function readWorking() {
  const status = attendance.status || {};
  return Boolean(status.working) && Date.now() - Number(status.at || 0) < 2 * 60 * 1000;
}

// Redraws a view and puts keyboard focus back on what it pointed at.
// A redraw is invisible: the same markup is left alone, and otherwise the
// scroll position, open <details> and focus survive it. Focus never scrolls,
// so a control coming back (Refresh after its wait) cannot pull the view up.
const painted = new WeakMap();

// The section being read: the first of the view's own blocks still on screen,
// named by its tag and first class, and how far it sits from the top. After
// a redraw the same block goes back to the same place, even when a message
// above it came or went.
function scrollAnchor(view) {
  if (!viewport || view.hidden || !viewport.getBoundingClientRect) return null;
  const top = viewport.getBoundingClientRect().top;
  for (const node of view.children || []) {
    const box = node.getBoundingClientRect();
    if (box.bottom > top + 1) return { name: anchorName(node), offset: box.top - top, scroll: viewport.scrollTop };
  }
  return { name: "", offset: 0, scroll: viewport.scrollTop };
}

// Cards share classes; their labels tell them apart.
function anchorName(node) {
  return `${node.tagName}|${node.getAttribute?.("aria-label") || (typeof node.className === "string" ? node.className : "")}`;
}

function restoreAnchor(view, anchor) {
  if (!anchor || view.hidden) return;
  viewport.scrollTop = anchor.scroll;
  const node = anchor.name && [...view.children].find((child) => anchorName(child) === anchor.name);
  if (!node) return;
  viewport.scrollTop += node.getBoundingClientRect().top - viewport.getBoundingClientRect().top - anchor.offset;
}

function repaint(view, html) {
  if (painted.get(view) === html) return;
  const active = document.activeElement;
  const key = focusKey(active, view) || (active === view || active === document.body ? carriedFocus : "");
  const open = [...(view.querySelectorAll?.("details[data-keep][open]") || [])].map((node) => node.dataset.keep);
  const anchor = scrollAnchor(view);
  // A field being typed in keeps its caret, not only its focus.
  let caret = null;
  try {
    if (key && active?.matches?.("input[type=text]")) caret = [active.selectionStart, active.selectionEnd];
  } catch {}
  view.innerHTML = html;
  painted.set(view, html);
  for (const name of open) view.querySelector(`details[data-keep="${cssEscape(name)}"]`)?.setAttribute("open", "");
  restoreAnchor(view, anchor);
  carriedFocus = "";
  const target = key ? view.querySelector(key) : null;
  if (target?.disabled) {
    carriedFocus = key;
    view.focus({ preventScroll: true });
  } else {
    target?.focus({ preventScroll: true });
    if (caret && target?.setSelectionRange) {
      try {
        target.setSelectionRange(...caret);
      } catch {}
    }
  }
}

// Settings → Academic calendar: "auto" picks UIC's for a BCA/MCA UID.
function calendarId() {
  return CuimsAttendance.calendarFor?.(prefs.calendar, savedLogin.uid) || "cu";
}

const calendarSelect = document.querySelector("#academic-calendar");
calendarSelect?.addEventListener("change", () => {
  prefs.calendar = calendarSelect.value;
  chrome.storage.local.set({ academicCalendar: prefs.calendar });
  paintAttendance();
  paintForecast();
});

// ---- since you last looked, and absences worth checking ----

// The saved baseline moves to the latest reads once they are on screen, so
// the next popup shows only what came after; this popup keeps comparing with
// the one it opened with until Got it.
function insightCards() {
  const I = globalThis.CuimsInsights;
  if (!I?.renderChanges || !attendance.snapshot?.subjects?.length) return { lead: "", checks: "" };
  const latest = I.capture({ snapshot: attendance.snapshot, leaves: leavesSaved, marks: marks.saved, result: grades.saved, owner: savedLogin.uid });
  seen.shown ||= seen.stored || latest;
  if (!I.sameView(seen.stored, latest)) {
    seen.stored = latest;
    chrome.storage.local.set({ seenBaseline: latest });
  }
  const titles = {};
  const codes = {};
  for (const subject of attendance.snapshot.subjects) {
    const key = CuimsAttendance.normCode(subject.code);
    titles[key] = subject.title;
    codes[key] = subject.code;
  }
  seen.codes = codes;
  seen.suspects = I.suspects({ history: attendance.history?.subjects || {}, leaves: leavesSaved, calendar: calendarId(), exams: attendance.snapshot.exams || [], titles });
  return {
    lead: I.renderChanges(I.changes(seen.shown, latest, { titles }), { since: seen.shown.at, leaves: leavesSaved }),
    checks: I.renderSuspects(seen.suspects),
  };
}

function paintAttendance() {
  const status = attendance.status || {};
  const working = readWorking();
  const analytics = attendance.snapshot?.subjects?.length
    ? CuimsAttendance.buildAnalytics(attendance.snapshot, new Date(), { goal: prefs.goal, calendar: calendarId() })
    : null;
  repaint(views.attendance, CuimsAttendance.renderAttendance(analytics, {
    ...(analytics ? insightCards() : {}),
    working,
    nextRefreshAt: attendance.nextRefreshAt,
    phase: status.phase,
    needsLogin: !hasLogin(),
    error: working ? "" : attendance.error || status.error || "",
    code: working ? "" : attendance.code || status.code || "",
  }));
  scheduleRefreshReady();
  updateRate();
  paintRate();
  return working;
}

// The crosshair lives on the drawn chart, so the half-minute redraw waits
// while the student is reading one.
const forecastCharts = CuimsAttendance.bindForecastCharts(views.forecast);

function forecastForPaint({ reuse = false } = {}) {
  if (!attendance.snapshot?.subjects?.length) {
    lastForecast = null;
    lastForecastKey = null;
    return null;
  }
  if (reuse && lastForecast) return lastForecast;
  const cal = calendarId();
  const plan = plannedSkips();
  const planSig = plan.join("\0");
  const minute = Math.floor(Date.now() / 60_000);
  const key = lastForecastKey;
  if (
    lastForecast &&
    key &&
    key.snapshot === attendance.snapshot &&
    key.history === attendance.history &&
    key.goal === prefs.goal &&
    key.calendar === cal &&
    key.planSig === planSig &&
    key.end === prefs.end &&
    key.day === forecastUi.day &&
    key.minute === minute
  ) {
    return lastForecast;
  }
  const forecast = CuimsAttendance.buildForecast(attendance.snapshot, attendance.history, new Date(), {
    goal: prefs.goal,
    calendar: cal,
    plan,
    end: prefs.end,
    day: forecastUi.day,
  });
  lastForecast = forecast;
  if (forecast?.plan) forecastUi.day = forecast.plan.day;
  lastForecastKey = {
    snapshot: attendance.snapshot,
    history: attendance.history,
    goal: prefs.goal,
    calendar: cal,
    planSig,
    end: prefs.end,
    day: forecastUi.day,
    minute,
  };
  return forecast;
}

function paintForecast({ force = true, reuse = false } = {}) {
  if (!force && forecastCharts.busy()) return readWorking();
  const status = attendance.status || {};
  const working = readWorking();
  const forecast = forecastForPaint({ reuse });
  repaint(views.forecast, CuimsAttendance.renderForecast(forecast, {
    working,
    phase: status.phase,
    expanded: forecastUi.expanded,
    calendar: forecastUi.calendar,
    nextRefreshAt: attendance.nextRefreshAt,
    timetableDueAt: Number(attendance.snapshot?.timetableDueAt || 0),
    error: working ? "" : attendance.error || status.error || "",
    code: working ? "" : attendance.code || status.code || "",
  }));
  scheduleRefreshReady();
  return working;
}

// Asked for and not read yet: the background waits out the page gap.
function marksWaiting() {
  const saved = marks.saved || {};
  const wanted = Number(marks.wantedAt || 0);
  return wanted > Number(saved.savedAt || 0) && wanted > Number(saved.triedAt || 0) && Date.now() - wanted < 10 * 60 * 1000;
}

function gradesWaiting() {
  const saved = grades.saved || {};
  const wanted = Number(grades.wantedAt || 0);
  return wanted > Number(saved.savedAt || 0) && wanted > Number(saved.triedAt || 0) && Date.now() - wanted < 10 * 60 * 1000;
}

// This session's subjects for the calculator: Marks View's current
// session, else the attendance report.
function gpaSubjects() {
  const current = marks.saved?.sessions?.[marks.saved?.current]?.subjects || [];
  const registered = Object.values(courseInfo?.courses || {})
    .filter((course) => course.title)
    .sort((a, b) => Number(a.order ?? 99) - Number(b.order ?? 99))
    .map((course) => ({ code: course.code, title: course.title }));
  return [registered, current, attendance.snapshot?.subjects || []];
}

// Course code -> credits, from the lecture plans read on My Courses.
function gpaCredits() {
  const out = {};
  for (const [code, course] of Object.entries(courseInfo?.courses || {})) if (course.plan?.credit != null) out[code] = course.plan.credit;
  return out;
}

function normalizeReveal(raw) {
  if (globalThis.CuimsResultView?.normalizeReveal) return CuimsResultView.normalizeReveal(raw);
  const value = raw && typeof raw === "object" ? raw : {};
  return {
    seenSem: Number(value.seenSem) || 0,
    unsealingSem: Number(value.unsealingSem) || 0,
    revealed: Array.isArray(value.revealed) ? value.revealed : [],
    slipMode: value.slipMode || "full",
    archivedPredictions: value.archivedPredictions && typeof value.archivedPredictions === "object" ? value.archivedPredictions : {},
  };
}

function resultSealed() {
  return Boolean(globalThis.CuimsResultView?.hasUnsealed?.(grades.saved, resultReveal));
}

function paintMarksDot() {
  if (marksDot) marksDot.hidden = !resultSealed();
}

function saveReveal(next) {
  resultReveal = normalizeReveal(next);
  chrome.storage.local.set({ resultReveal });
  paintMarksDot();
}

// Keep a snapshot of any GPA calculator prediction that matches an official
// semester result, so clearing the calculator for the next semester keeps
// the "Your call vs. CUIMS" scorecard available.
function archivePredictionIfMatched(latest = globalThis.CuimsMarks?.latestSemester?.(grades.saved), { force = false } = {}) {
  const M = globalThis.CuimsMarks;
  if (!latest || latest.sem == null || !gpaCalc?.rows?.length) return;
  if (!force && resultReveal.archivedPredictions?.[latest.sem]) return;
  if (!M?.comparePrediction?.(gpaCalc, latest)) return;
  saveReveal({
    ...resultReveal,
    archivedPredictions: {
      ...resultReveal.archivedPredictions,
      [latest.sem]: { rows: gpaCalc.rows.map((row) => ({ ...row })), savedAt: Date.now() },
    },
  });
}

// Hide an unsealed semester from the GPA calculator and Internals teaser so
// nothing spoils the reveal before the student opens it.
function unsealedSafeResult() {
  if (!resultSealed() || !grades.saved) return grades.saved;
  const latest = globalThis.CuimsMarks?.latestSemester?.(grades.saved);
  const prior = (grades.saved.semesters || []).filter((sem) => sem.sem !== latest?.sem);
  return prior.length ? { ...grades.saved, cgpa: null, semesters: prior } : null;
}

function gpaHtml() {
  const status = attendance.status || {};
  const sealed = resultSealed();
  const notice = sealed ? globalThis.CuimsResultView?.renderSealedNotice?.(grades.saved, resultReveal) || "" : "";
  return CuimsAttendance.marksPartSwitch("gpa", { resultDot: sealed }) + notice + CuimsAttendance.renderGpa(gpaCalc, unsealedSafeResult(), gpaSubjects(), {
    working: readWorking(),
    resultWaiting: gradesWaiting(),
    hasLogin: hasLogin(),
    now: new Date(),
    phase: status.phase,
    credits: gpaCredits(),
  });
}

function paintMarks() {
  const status = attendance.status || {};
  const working = readWorking();
  const sealed = resultSealed();
  paintMarksDot();
  if (marksUi.part === "gpa") {
    repaint(views.marks, gpaHtml());
    scheduleRefreshReady();
    return working;
  }
  if (marksUi.part === "result" && globalThis.CuimsResultView?.renderResult) {
    repaint(views.marks, CuimsAttendance.marksPartSwitch("result", { resultDot: sealed }) + CuimsResultView.renderResult(grades.saved, {
      working,
      phase: status.phase,
      nextRefreshAt: attendance.nextRefreshAt,
      resultWaiting: gradesWaiting(),
      hasLogin: hasLogin(),
      reveal: resultReveal,
      calc: gpaCalc,
      marksSaved: marks.saved,
      includeSkills: marks.includeSkills,
      plans: courseInfo?.courses || null,
      error: working ? "" : attendance.error || status.error || "",
      code: working ? "" : attendance.code || status.code || "",
    }));
    scheduleRefreshReady();
    return working;
  }
  const notice = sealed ? globalThis.CuimsResultView?.renderSealedNotice?.(grades.saved, resultReveal) || "" : "";
  repaint(views.marks, CuimsAttendance.marksPartSwitch("internals", { resultDot: sealed }) + notice + CuimsAttendance.renderMarks(marks.saved, {
    working,
    phase: status.phase,
    nextRefreshAt: attendance.nextRefreshAt,
    session: marksUi.session,
    includeSkills: marks.includeSkills,
    plans: courseInfo?.courses || null,
    result: unsealedSafeResult(),
    resultSealed: sealed,
    resultWaiting: gradesWaiting(),
    waiting: marksWaiting(),
    error: working ? "" : attendance.error || status.error || "",
    code: working ? "" : attendance.code || status.code || "",
  }));
  scheduleRefreshReady();
  return working;
}

function paintData() {
  if (paintDataRaf && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(paintDataRaf);
    paintDataRaf = 0;
  }
  if (currentView === "attendance") return paintAttendance();
  if (currentView === "forecast") return paintForecast();
  if (currentView === "marks") return paintMarks();
  return readWorking();
}

function schedulePaintData() {
  if (typeof requestAnimationFrame !== "function") {
    paintData();
    return;
  }
  if (paintDataRaf) return;
  paintDataRaf = requestAnimationFrame(() => {
    paintDataRaf = 0;
    paintData();
  });
}

function resultRefreshWanted() {
  const saved = grades.saved;
  if (!saved?.savedAt && !saved?.triedAt) return true;
  if (Date.now() - Number(saved?.savedAt || 0) <= MARKS_STALE_MS) return false;
  return marksUi.part === "result" || Boolean(globalThis.CuimsMarks?.latestSemester?.(saved)?.provisional);
}

// A refresh that also reads Marks View (and Result, the first time or when
// asked): the ask goes first, so the read that follows sees it.
function fetchMarks({ result = resultRefreshWanted(), marksToo = true } = {}) {
  if (Date.now() < Number(attendance.nextRefreshAt || 0)) return false;
  const ask = {};
  if (marksToo) ask.marksWantedAt = marks.wantedAt = Date.now();
  if (result) ask.resultWantedAt = grades.wantedAt = Date.now();
  if (!Object.keys(ask).length) return false;
  chrome.storage.local.set(ask, fetchAttendance);
  return true;
}

function fetchAttendance() {
  if (Date.now() < Number(attendance.nextRefreshAt || 0)) return;
  attendance.error = "";
  attendance.code = "";
  attendance.status = { working: true, phase: "Checking your CUIMS session…", at: Date.now() };
  paintData();
  askBackground({ type: "cuims-clear:attendance-refresh" }, (response) => {
    if (!response) {
      attendance.status = null;
      attendance.error = "Could not reach the extension background. Try again.";
      attendance.code = "";
    } else {
      attendance.snapshot = response.snapshot || attendance.snapshot;
      attendance.error = response.error || "";
      attendance.code = response.code || "";
      attendance.nextRefreshAt = response.nextRefreshAt || 0;
      attendance.status = { working: false };
    }
    paintData();
  });
}

// ---- LMS deadlines (deadlines-model.js, deadlines-bg.js) ----

// Opening Due reads the LMS when the last read is this old.
const DEADLINES_STALE_MS = 30 * 60 * 1000;
let deadlines = null;
let autoDeadlines = false;

function paintDue() {
  if (globalThis.CuimsDeadlines?.render && views.due) repaint(views.due, CuimsDeadlines.render(deadlines, { now: new Date() }));
}

function fetchDeadlines() {
  if (deadlines?.working) return;
  deadlines = { ...(deadlines || {}), working: true };
  paintDue();
  askBackground({ type: "cuims-clear:deadlines-refresh" }, (answer) => {
    deadlines = answer && typeof answer === "object" ? { ...answer, working: false } : { ...(deadlines || {}), working: false, state: "error", error: "the extension background did not answer" };
    paintDue();
  });
}

views.due?.addEventListener("click", (event) => {
  if (event.target.closest("[data-deadlines-refresh]")) {
    fetchDeadlines();
    return;
  }
  if (event.target.closest("[data-deadlines-ics]")) {
    const file = globalThis.CuimsCalendarExport?.deadlinesIcs(deadlines?.events || []);
    if (!file) return;
    CuimsCalendarExport.download(file.text, "lms-deadlines.ics");
    showStatus(`${file.count} ${file.count === 1 ? "deadline" : "deadlines"} saved as a calendar file`);
  }
});

// ---- views ----

function showView(name, { remember = true } = {}) {
  if (!views[name]) name = "login";
  for (const key of Object.keys(views)) {
    const active = key === name;
    views[key].hidden = !active;
    tabs[key].setAttribute("aria-selected", String(active));
    tabs[key].tabIndex = active ? 0 : -1;
  }
  if (currentView && currentView !== name && viewport) viewport.scrollTop = 0;
  currentView = name;
  if (remember) chrome.storage.local.set({ popupView: name });
  window.clearInterval(repaintTimer);
  window.clearTimeout(refreshReadyTimer);
  window.clearTimeout(timetableTimer);
  paintRate();
  if (name === "club") {
    club.show();
    clubDot.hidden = true;
  } else club.hide();
  if (name === "theme") renderThemes();
  if (name === "due") {
    paintDue();
    if (!autoDeadlines && !deadlines?.working && Date.now() - Number(deadlines?.savedAt || 0) > DEADLINES_STALE_MS && Date.now() - Number(deadlines?.triedAt || 0) > 2 * 60 * 1000) {
      autoDeadlines = true;
      fetchDeadlines();
    }
    repaintTimer = window.setInterval(paintDue, 30_000);
    return;
  }
  if (!DATA_VIEWS.has(name)) return;
  if (name === "marks") {
    if (resultSealed()) marksUi.part = "result";
    const working = paintData();
    // Opened with nothing read, or a read from over 12 hours ago: one ask.
    const cooling = Date.now() < Number(attendance.nextRefreshAt || 0);
    const marksStale = Date.now() - Number(marks.saved?.savedAt || 0) > MARKS_STALE_MS && !marksWaiting();
    const resultDue = resultRefreshWanted() && !gradesWaiting();
    if (!autoMarksRead && !working && !cooling && hasLogin() && (marksStale || resultDue)) {
      autoMarksRead = true;
      fetchMarks({ marksToo: marksStale, result: resultDue });
    }
    repaintTimer = window.setInterval(paintMarks, 30_000);
    return;
  }
  // A normal read is the report calls alone, outside CUIMS's page limit; the
  // background spaces out any page it needs (attendance-daemon.js).
  const working = paintData();
  const fetchedAt = Date.parse(attendance.snapshot?.fetchedAt || "") || 0;
  const cooling = Date.now() < Number(attendance.nextRefreshAt || 0);
  if (!autoRead && !working && !cooling && Date.now() - fetchedAt > STALE_MS) {
    autoRead = true;
    fetchAttendance();
  }
  repaintTimer = window.setInterval(() => (currentView === "forecast" ? paintForecast({ force: false }) : paintAttendance()), 30_000);
}

// A vertical tab list: arrows move and select, Home and End jump.
const ORDER = Object.keys(tabs);
for (const [name, tab] of Object.entries(tabs)) {
  tab.addEventListener("click", () => showView(name));
  tab.addEventListener("keydown", (event) => {
    const index = ORDER.indexOf(name);
    const moves = {
      ArrowDown: index + 1,
      ArrowRight: index + 1,
      ArrowUp: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: ORDER.length - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = ORDER[(moves[event.key] + ORDER.length) % ORDER.length];
    showView(next);
    tabs[next].focus();
  });
}

// Buttons anywhere that send the student to another section.
document.addEventListener?.("click", (event) => {
  const jump = event.target.closest?.("[data-goto]");
  if (!jump || !views[jump.dataset.goto]) return;
  if (jump.dataset.play) club.play();
  showView(jump.dataset.goto);
  tabs[jump.dataset.goto].focus();
});

function setGoal(goal) {
  prefs.goal = goal;
  chrome.storage.local.set({ attendanceGoal: prefs.goal });
}

views.attendance.addEventListener("click", async (event) => {
  if (event.target.closest("#fetch-attendance")) {
    fetchAttendance();
    return;
  }
  if (event.target.closest("[data-insights-done]")) {
    seen.shown = seen.stored;
    paintAttendance();
    views.attendance.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest("[data-insights-copy]")) {
    const copied = await copyText(CuimsInsights.suspectText(seen.suspects, { codes: seen.codes }));
    showStatus(copied ? "List copied" : "Could not copy");
    return;
  }
  const goal = event.target.closest("[data-goal]");
  if (goal) {
    setGoal(goal.dataset.goal);
    paintAttendance();
    views.attendance.querySelector(`[data-goal="${prefs.goal}"]`)?.focus({ preventScroll: true });
  }
});

// ---- forecast ----

// The planner's keys are "<day>|<class>"; the day is the first ten characters.
function dayOfKey(key) {
  return String(key).slice(0, 10);
}

function setEnd(key) {
  prefs.end = key;
  chrome.storage.local.set({ forecastEnd: key });
}

function shiftDay(key, days) {
  const number = CuimsAttendance.dayNumber(key);
  return number == null ? "" : CuimsAttendance.dayKeyOf(number + days);
}

function cancelGpaSave() {
  window.clearTimeout(gpaSaveTimer);
  gpaSaveTimer = 0;
  gpaSaveDirty = false;
}

function flushGpaSave() {
  window.clearTimeout(gpaSaveTimer);
  gpaSaveTimer = 0;
  if (!gpaSaveDirty) return;
  gpaSaveDirty = false;
  chrome.storage.local.set({ gpaCalc });
}

function scheduleGpaSave({ immediate = false } = {}) {
  gpaSaveDirty = true;
  if (immediate) {
    flushGpaSave();
    return;
  }
  window.clearTimeout(gpaSaveTimer);
  gpaSaveTimer = window.setTimeout(flushGpaSave, GPA_SAVE_DEBOUNCE_MS);
}

// The calculator's rows as shown become the typed ones on the first edit.
function editGpa(change, { immediate = true } = {}) {
  if (!gpaCalc.edited) {
    gpaCalc = {
      ...gpaCalc,
      rows: CuimsAttendance.gpaRows(gpaCalc, unsealedSafeResult(), gpaSubjects(), gpaCredits()).map(({ fromPlan, ...row }) => ({ ...row })),
      edited: true,
    };
  }
  change(gpaCalc);
  scheduleGpaSave({ immediate });
}

// Typing changes only the figures, so the caret stays put; anything that
// changes the markup's shape redraws it.
function gpaTyped() {
  const html = gpaHtml();
  if (CuimsAttendance.patchGpa(views.marks, html)) painted.set(views.marks, html);
  else repaint(views.marks, html);
}

function gpaField(event, { immediate = event.type === "change" } = {}) {
  const node = event.target;
  const field = node.dataset?.gpaField;
  if (!field) return false;
  const value = String(node.value || "").slice(0, 80);
  if (node.dataset.gpaRow != null) {
    const index = Number(node.dataset.gpaRow);
    editGpa((calc) => {
      if (calc.rows[index]) calc.rows[index][field] = value;
    }, { immediate });
  } else if (node.dataset.gpaPast != null) {
    const index = Number(node.dataset.gpaPast);
    editGpa((calc) => {
      calc.past = calc.past?.length ? calc.past : [{ sgpa: "", credits: "" }];
      if (calc.past[index]) calc.past[index][field] = value;
    }, { immediate });
  } else if (field === "target") {
    gpaCalc = { ...gpaCalc, target: value };
    scheduleGpaSave({ immediate });
  }
  gpaTyped();
  return true;
}

views.marks.addEventListener("input", (event) => gpaField(event, { immediate: false }));
views.marks.addEventListener("focusout", (event) => {
  if (event.target?.dataset?.gpaField) flushGpaSave();
});
window.addEventListener?.("pagehide", flushGpaSave);
document.addEventListener?.("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushGpaSave();
});

async function exportResultSlip(action) {
  const latest = globalThis.CuimsMarks?.latestSemester?.(grades.saved);
  const canvas = latest && globalThis.CuimsResultView?.drawResultSlip?.(latest, { mode: resultReveal.slipMode });
  if (!canvas) return showStatus("Couldn't draw the result slip.");
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return showStatus("Couldn't draw the result slip.");
  if (action === "copy") {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      showStatus("Result slip copied. Paste it anywhere.");
    } catch {
      showStatus("This browser won't copy images. Use Save image.");
    }
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = globalThis.CuimsResultView?.slipFilename?.(latest) || "cuims-clear-result.png";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  showStatus("Result slip saved to Downloads.");
}

views.marks.addEventListener("click", (event) => {
  const part = event.target.closest("[data-marks-part]");
  if (part) {
    flushGpaSave();
    const next = part.dataset.marksPart;
    marksUi.part = next === "gpa" || next === "result" ? next : "internals";
    chrome.storage.local.set({ marksPart: marksUi.part });
    paintMarks();
    if (marksUi.part === "result" && !autoMarksRead && !readWorking() && Date.now() >= Number(attendance.nextRefreshAt || 0) && hasLogin() && resultRefreshWanted() && !gradesWaiting()) {
      autoMarksRead = true;
      fetchMarks({ marksToo: false, result: true });
    }
    viewport?.scrollTo?.({ top: 0 });
    views.marks.querySelector(`[data-marks-part="${marksUi.part}"]`)?.focus({ preventScroll: true });
    return;
  }
  const unseal = event.target.closest("[data-result-unseal]");
  if (unseal) {
    const latest = globalThis.CuimsMarks?.latestSemester?.(grades.saved);
    if (!latest) return;
    if (unseal.dataset.resultUnseal === "step") {
      saveReveal({ ...resultReveal, unsealingSem: latest.sem, revealed: [] });
    } else {
      saveReveal({ ...resultReveal, seenSem: Math.max(resultReveal.seenSem, latest.sem), unsealingSem: 0, revealed: [] });
    }
    paintMarks();
    return;
  }
  const flip = event.target.closest("[data-result-flip]");
  if (flip) {
    const latest = globalThis.CuimsMarks?.latestSemester?.(grades.saved);
    if (!latest) return;
    const index = Number(flip.dataset.resultFlip);
    const course = latest.courses[index];
    if (!course) return;
    const R = globalThis.CuimsResultView;
    const base = resultReveal.unsealingSem === latest.sem ? resultReveal.revealed : [];
    const key = R?.courseRevealKey ? R.courseRevealKey(course, index) : index;
    const revealed = [...new Set([...base, key])];
    const done = R?.isCourseRevealed
      ? latest.courses.every((c, i) => R.isCourseRevealed(revealed, c, i))
      : revealed.length >= latest.courses.length;
    if (done) {
      saveReveal({ ...resultReveal, seenSem: Math.max(resultReveal.seenSem, latest.sem), unsealingSem: 0, revealed: [] });
      showStatus(`Semester ${latest.sem} unsealed`);
    } else {
      saveReveal({ ...resultReveal, unsealingSem: latest.sem, revealed });
    }
    paintMarks();
    return;
  }
  if (event.target.closest("[data-result-next-sem]")) {
    archivePredictionIfMatched(globalThis.CuimsMarks?.latestSemester?.(grades.saved), { force: true });
    cancelGpaSave();
    gpaCalc = { rows: [], past: [], target: "", edited: false };
    chrome.storage.local.set({ gpaCalc, marksPart: "gpa" });
    marksUi.part = "gpa";
    paintMarks();
    showStatus("GPA calculator cleared for next semester");
    return;
  }
  const slipMode = event.target.closest("[data-slip-mode]");
  if (slipMode) {
    saveReveal({ ...resultReveal, slipMode: slipMode.dataset.slipMode });
    paintMarks();
    views.marks.querySelector(`[data-slip-mode="${resultReveal.slipMode}"]`)?.focus({ preventScroll: true });
    return;
  }
  const slipAction = event.target.closest("[data-slip-action]");
  if (slipAction) {
    exportResultSlip(slipAction.dataset.slipAction);
    return;
  }
  if (event.target.closest("[data-gpa-add]")) {
    editGpa((calc) => calc.rows.length < 16 && calc.rows.push({ title: "", code: "", credits: "", grade: "" }));
    paintMarks();
    views.marks.querySelector(`#gpa-r${gpaCalc.rows.length - 1}-title`)?.focus({ preventScroll: true });
    return;
  }
  const remove = event.target.closest("[data-gpa-remove]");
  if (remove) {
    editGpa((calc) => calc.rows.splice(Number(remove.dataset.gpaRemove), 1));
    paintMarks();
    return;
  }
  if (event.target.closest("[data-gpa-past-add]")) {
    editGpa((calc) => {
      calc.past = calc.past?.length ? calc.past : [{ sgpa: "", credits: "" }];
      calc.past.push({ sgpa: "", credits: "" });
    });
    paintMarks();
    views.marks.querySelector(`#gpa-p${gpaCalc.past.length - 1}-sgpa`)?.focus({ preventScroll: true });
    return;
  }
  const pastRemove = event.target.closest("[data-gpa-past-remove]");
  if (pastRemove) {
    editGpa((calc) => calc.past?.splice(Number(pastRemove.dataset.gpaPastRemove), 1));
    paintMarks();
    return;
  }
  if (event.target.closest("[data-gpa-reset]")) {
    cancelGpaSave();
    gpaCalc = { ...gpaCalc, rows: [], edited: false };
    chrome.storage.local.set({ gpaCalc });
    paintMarks();
    views.marks.querySelector("#gpa-r0-credits")?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest("[data-marks-refresh]")) {
    fetchMarks();
    return;
  }
  if (event.target.closest("[data-result-refresh]")) {
    fetchMarks({ result: true, marksToo: false });
    return;
  }
  const session = event.target.closest("[data-marks-session]");
  if (session) {
    marksUi.session = session.dataset.marksSession;
    paintMarks();
  }
});

views.marks.addEventListener("change", (event) => {
  if (event.target.matches("select[data-gpa-field]")) return void gpaField(event, { immediate: true });
  if (!event.target.matches("[data-marks-skills]")) return;
  marks.includeSkills = event.target.checked;
  chrome.storage.local.set({ marksIncludeSkills: marks.includeSkills });
  paintMarks();
});

views.forecast.addEventListener("click", (event) => {
  const target = event.target;
  const focusAfter = (selector) => views.forecast.querySelector(selector)?.focus({ preventScroll: true });
  if (calendarClick(target)) return;
  if (target.closest("[data-action='refresh']")) {
    fetchAttendance();
    return;
  }
  const goal = target.closest("[data-goal]");
  if (goal) {
    setGoal(goal.dataset.goal);
    paintForecast();
    focusAfter(`[data-goal="${prefs.goal}"]`);
    return;
  }
  const day = target.closest("[data-plan-day]");
  if (day) {
    forecastUi.day = day.dataset.planDay;
    paintForecast();
    focusAfter(`[data-plan-day="${cssEscape(forecastUi.day)}"]`);
    return;
  }
  const row = target.closest("[data-plan-key]");
  if (row) {
    const key = row.dataset.planKey;
    const keys = new Set(plannedSkips());
    if (keys.has(key)) keys.delete(key);
    else keys.add(key);
    savePlan([...keys]);
    paintForecast();
    focusAfter(`[data-plan-key="${cssEscape(key)}"]`);
    return;
  }
  if (target.closest("[data-plan-whole]")) {
    const keys = [...views.forecast.querySelectorAll("[data-plan-key]")].map((node) => node.dataset.planKey);
    savePlan([...plannedSkips(), ...keys]);
    paintForecast();
    focusAfter("[data-plan-clear='day']");
    return;
  }
  const clear = target.closest("[data-plan-clear]");
  if (clear) {
    savePlan(clear.dataset.planClear === "all" ? [] : plannedSkips().filter((key) => dayOfKey(key) !== forecastUi.day));
    paintForecast();
    focusAfter(`[data-plan-day="${cssEscape(forecastUi.day)}"]`);
    return;
  }
  const subject = target.closest("[data-subject]");
  if (subject) {
    const code = subject.dataset.subject;
    forecastUi.expanded = forecastUi.expanded === code ? "" : code;
    paintForecast({ reuse: true });
    focusAfter(`[data-subject="${cssEscape(code)}"]`);
    return;
  }
  const step = target.closest("[data-end-step]");
  if (step) {
    const current = prefs.end || paintedEnd();
    const days = Number(step.dataset.endStep);
    let next = shiftDay(current, days);
    // CU's last day can be behind us (classes over): a week later starts
    // no earlier than today.
    if (next && days > 0 && next < todayKey()) next = todayKey();
    if (next && next >= todayKey()) setEnd(next);
    // Back past today, when CU's own day is already behind us: CU's day.
    else if (next && days < 0 && prefs.end && (lastForecast?.end?.estimate || "") < todayKey()) setEnd("");
    paintForecast();
    focusAfter(`[data-end-step="${step.dataset.endStep}"]`);
    return;
  }
  if (target.closest("[data-end-reset]")) {
    setEnd("");
    openCalendar(false);
    paintForecast();
    focusAfter("[data-end-step='7']");
  }
});

// ---- the last-day calendar ----

function openCalendar(open, focus = "") {
  forecastUi.calendar = { open, month: focus.slice(0, 7), focus };
}

function shiftMonth(month, by) {
  const [year, index] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, index - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function calendarClick(target) {
  const focus = (selector) => views.forecast.querySelector(selector)?.focus({ preventScroll: true });
  if (target.closest("[data-cal-toggle]")) {
    openCalendar(!forecastUi.calendar.open, paintedEnd());
    paintForecast({ reuse: true });
    if (forecastUi.calendar.open) {
      views.forecast.querySelector(".fc-cal")?.scrollIntoView({ block: "nearest" });
      focus(".fc-cal-day[tabindex='0']");
    } else focus("[data-cal-toggle]");
    return true;
  }
  const move = target.closest("[data-cal-month]");
  if (move) {
    const month = shiftMonth(forecastUi.calendar.month || paintedEnd().slice(0, 7), Number(move.dataset.calMonth));
    forecastUi.calendar = { open: true, month, focus: "" };
    paintForecast({ reuse: true });
    // At the earliest month the back button is disabled; focus goes to the days.
    const again = views.forecast.querySelector(`[data-cal-month="${move.dataset.calMonth}"]`);
    if (again && !again.disabled) again.focus({ preventScroll: true });
    else focus(".fc-cal-day[tabindex='0']");
    return true;
  }
  const day = target.closest("[data-cal-day]");
  if (day && !day.disabled) {
    setEnd(day.dataset.calDay);
    openCalendar(false);
    paintForecast();
    focus("[data-cal-toggle]");
    return true;
  }
  if (target.closest("[data-cal-close]")) {
    openCalendar(false);
    paintForecast({ reuse: true });
    focus("[data-cal-toggle]");
    return true;
  }
  return false;
}

// The last day as drawn, for the calendar's starting month.
function paintedEnd() {
  return lastForecast?.end?.key || todayKey();
}

// Arrow keys walk the days, Page Up and Down the months, Esc closes.
views.forecast.addEventListener("keydown", (event) => {
  if (!event.target.closest?.(".fc-cal")) return;
  if (event.key === "Escape") {
    event.preventDefault();
    openCalendar(false);
    paintForecast({ reuse: true });
    views.forecast.querySelector("[data-cal-toggle]")?.focus({ preventScroll: true });
    return;
  }
  const day = event.target.closest("[data-cal-day]");
  const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  if (!day || !(event.key in steps || event.key === "PageUp" || event.key === "PageDown")) return;
  event.preventDefault();
  let next;
  if (event.key in steps) next = shiftDay(day.dataset.calDay, steps[event.key]);
  else {
    const month = shiftMonth(day.dataset.calDay.slice(0, 7), event.key === "PageUp" ? -1 : 1);
    const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    next = `${month}-${String(Math.min(Number(day.dataset.calDay.slice(8)), days)).padStart(2, "0")}`;
  }
  if (!next || next < todayKey()) return;
  forecastUi.calendar = { open: true, month: next.slice(0, 7), focus: next };
  paintForecast({ reuse: true });
  views.forecast.querySelector(`[data-cal-day="${next}"]`)?.focus({ preventScroll: true });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.attendanceLastAttemptAt) attendance.lastAttemptAt = changes.attendanceLastAttemptAt.newValue || 0;
  if (changes.attendanceBackoffUntil) attendance.backoffUntil = changes.attendanceBackoffUntil.newValue || 0;
  if (changes.pagesPausedUntil) attendance.pagesPausedUntil = Number(changes.pagesPausedUntil.newValue || 0);
  if (changes.pagesPausedAt) attendance.pagesPausedAt = Number(changes.pagesPausedAt.newValue || 0);
  if (changes.tabLimitedAt) attendance.tabLimitedAt = Number(changes.tabLimitedAt.newValue || 0);
  if (changes.tabMenuOkAt) attendance.tabMenuOkAt = Number(changes.tabMenuOkAt.newValue || 0);
  if (changes.attendanceSnapshot) attendance.snapshot = changes.attendanceSnapshot.newValue || null;
  if (changes.attendanceStatus) {
    attendance.status = changes.attendanceStatus.newValue || null;
    attendance.error = "";
    attendance.code = "";
  }
  if (changes.attendanceLastAttemptAt || changes.attendanceBackoffUntil || changes.pagesPausedUntil || changes.pagesPausedAt || changes.tabLimitedAt || changes.tabMenuOkAt || changes.attendanceStatus) {
    attendance.nextRefreshAt = refreshAt(attendance.lastAttemptAt, attendance.backoffUntil);
  }
  if (changes.attendanceHistory) attendance.history = changes.attendanceHistory.newValue || null;
  if (changes.attendanceLeaves) leavesSaved = changes.attendanceLeaves.newValue || null;
  if (changes.seenBaseline) {
    seen.stored = changes.seenBaseline.newValue || null;
    if (!changes.seenBaseline.newValue) seen.shown = null;
  }
  if (changes.attendancePlan) prefs.plan = readPlan(changes.attendancePlan.newValue);
  if (changes.forecastEnd) prefs.end = String(changes.forecastEnd.newValue || "");
  if (changes.attendanceExamMarks) marks.saved = changes.attendanceExamMarks.newValue || null;
  if (changes.marksWantedAt) marks.wantedAt = Number(changes.marksWantedAt.newValue || 0);
  if (changes.attendanceResult) {
    grades.saved = changes.attendanceResult.newValue || null;
    archivePredictionIfMatched();
    paintMarksDot();
  }
  if (changes.resultReveal) {
    resultReveal = normalizeReveal(changes.resultReveal.newValue);
    paintMarksDot();
  }
  if (changes.lmsDeadlines) {
    deadlines = changes.lmsDeadlines.newValue || null;
    if (currentView === "due") paintDue();
  }
  if (changes.resultWantedAt) grades.wantedAt = Number(changes.resultWantedAt.newValue || 0);
  if (changes.marksIncludeSkills) marks.includeSkills = changes.marksIncludeSkills.newValue !== false;
  if (changes.attendanceCourseInfo) courseInfo = changes.attendanceCourseInfo.newValue || null;
  // Only a clear from elsewhere (a new UID, Delete) reaches the calculator;
  // its own writes are already on screen.
  const gpaCleared = Boolean(changes.gpaCalc && !changes.gpaCalc.newValue);
  if (gpaCleared) {
    cancelGpaSave();
    gpaCalc = { rows: [], past: [], target: "", edited: false };
  }
  if (
    changes.attendanceSnapshot ||
    changes.attendanceStatus ||
    changes.attendanceHistory ||
    changes.attendanceLeaves ||
    changes.attendanceLastAttemptAt ||
    changes.attendanceBackoffUntil ||
    changes.pagesPausedUntil ||
    changes.pagesPausedAt ||
    changes.tabLimitedAt ||
    changes.tabMenuOkAt ||
    changes.attendanceExamMarks ||
    changes.attendanceResult ||
    changes.resultReveal ||
    changes.marksIncludeSkills ||
    changes.seenBaseline ||
    changes.attendancePlan ||
    changes.forecastEnd ||
    changes.attendanceCourseInfo ||
    gpaCleared
  ) {
    schedulePaintData();
  }
  // A switch flipped elsewhere (the LMS page's own Original view button).
  let flipped = false;
  for (const key of Object.keys(SWITCH_DEFAULTS)) {
    if (!changes[key]) continue;
    settings[key] = changes[key].newValue ?? SWITCH_DEFAULTS[key];
    flipped = true;
  }
  if (changes.themeMotion) applyThemeMotion(settings.themeMotion);
  if (flipped) paintSwitches();
});

// Firefox lets people withdraw an MV3 add-on's site access (Chrome can too). Without it the
// login page is left alone and the background cannot reach CUIMS.
function checkSiteAccess() {
  chrome.permissions.contains({ origins: SITE_ORIGINS }, (granted) => {
    accessBanner.hidden = Boolean(granted);
  });
}

document.querySelector("#grant-access").addEventListener("click", () => {
  chrome.permissions.request({ origins: SITE_ORIGINS }, (granted) => {
    accessBanner.hidden = Boolean(granted);
    if (granted) showStatus("Access allowed. Reload CUIMS.");
  });
});

checkSiteAccess();

// ---- store rating ----

const rateAsk = rateNudge?.querySelector(".rate-ask");
const rateConfirm = rateNudge?.querySelector(".rate-confirm");
let rateState = null;
let rateReady = false;
let rateTimer = 0;
let rateLeft = 0;
let rateStarted = 0;

function readFailed() {
  const status = attendance.status || {};
  return Boolean(attendance.error || attendance.code || status.error || status.code);
}

// Only beside the attendance it is asking about, and never under an error.
function paintRate() {
  if (!rateNudge) return;
  // One notice at a time: an update or its news comes first.
  rateNudge.hidden = !(rateShow && currentView === "attendance" && attendance.snapshot?.subjects?.length && !readFailed() && !updateShowing());
  if (rateAsk) rateAsk.hidden = rateShow !== "ask";
  if (rateConfirm) rateConfirm.hidden = rateShow !== "confirm";
  if (rateNudge.hidden) settleRate();
}

function saveRate(next, show) {
  rateState = next;
  rateShow = show;
  chrome.storage.local.set({ rateNudge: next });
  settleRate();
  paintRate();
}

// The day's first ask sits under the header for a few seconds, then moves to
// the bottom strip. The countdown waits while the pointer or focus is on it.
function liftRate() {
  if (!rateNudge || !viewport) return;
  viewport.before?.(rateNudge);
  rateNudge.classList.add("is-top");
  rateLeft = globalThis.CuimsRate.TOP_MS;
  runRateTimer();
}

function runRateTimer() {
  window.clearTimeout(rateTimer);
  rateStarted = Date.now();
  rateNudge.classList.remove("is-paused");
  rateTimer = window.setTimeout(settleRate, rateLeft);
}

function pauseRateTimer() {
  if (!rateNudge?.classList.contains("is-top") || rateNudge.classList.contains("is-paused")) return;
  window.clearTimeout(rateTimer);
  rateLeft = Math.max(0, rateLeft - (Date.now() - rateStarted));
  rateNudge.classList.add("is-paused");
}

function resumeRateTimer() {
  if (!rateNudge?.classList.contains("is-top") || rateNudge.matches?.(":hover, :focus-within")) return;
  runRateTimer();
}

function settleRate() {
  window.clearTimeout(rateTimer);
  if (!rateNudge?.classList.contains("is-top")) return;
  rateNudge.classList.remove("is-top", "is-paused");
  viewport.after?.(rateNudge);
}

function setupRate(stored) {
  const rate = globalThis.CuimsRate;
  if (!rate || !rateNudge) return;
  const shop = rate.store(globalThis.location?.protocol);
  for (const link of document.querySelectorAll(".rate-link")) {
    link.href = shop.url;
    link.addEventListener("click", () => saveRate(rate.opened(rateState), rateState?.done ? "" : "confirm"));
  }
  for (const name of document.querySelectorAll(".rate-store")) name.textContent = shop.name;
  rateNudge.addEventListener("click", (event) => {
    const action = event.target.closest?.("[data-rate]")?.dataset.rate;
    if (action === "rated") {
      saveRate(rate.rated(rateState), "");
      showStatus("Thank you!");
    } else if (action === "not-yet") saveRate(rate.notYet(rateState), "ask");
    else if (action === "snooze") saveRate(rate.snooze(rateState, Date.now()), "");
  });
  for (const type of ["pointerenter", "focusin"]) rateNudge.addEventListener(type, pauseRateTimer);
  rateNudge.addEventListener("pointerleave", resumeRateTimer);
  rateNudge.addEventListener("focusout", () => window.setTimeout(resumeRateTimer));

  rateState = stored.rateNudge;
  rateReady = true;
  updateRate();
}

function updateRate() {
  if (!rateReady || currentView !== "attendance") return;
  const healthy = Boolean(attendance.snapshot?.subjects?.length) && !readFailed();
  const { state, show, top } = CuimsRate.step(rateState, { now: Date.now(), today: todayKey(), healthy });
  if (JSON.stringify(state) !== JSON.stringify(rateState)) chrome.storage.local.set({ rateNudge: state });
  rateState = state;
  rateShow = show;
  if (top) liftRate();
}

// ---- updates: popup-updates.js ----

// ---- 1.0 ----

const clubDot = document.querySelector("#club-dot");
// The 1.0 page (celebrate.js); a page without it still works.
const club = (views.club && globalThis.CuimsClub?.mount(views.club, { announce: showStatus })) || { show() {}, hide() {}, play() {}, repaint() {} };

// ---- themes: popup-themes.js ----

CuimsThemes.onChange(useTheme);

// Tell notices.js (loaded next) that popup.js batches cuimsPageShapes in its
// startup read, avoiding a second chrome.storage.local.get on every open.
(globalThis.CuimsNotices = globalThis.CuimsNotices || {}).managed = true;

// Last, so every section above is ready even when storage answers at once.
chrome.storage.local.get(
  {
    ...SWITCH_DEFAULTS,
    theme: CuimsThemes.DEFAULT || "clear",
    cuimsPageShapes: {},
    uid: "",
    password: "",
    attendanceSnapshot: null,
    attendanceStatus: null,
    attendanceLastAttemptAt: 0,
    attendanceBackoffUntil: 0,
    pagesPausedUntil: 0,
    pagesPausedAt: 0,
    tabLimitedAt: 0,
    tabMenuOkAt: 0,
    popupView: "",
    attendanceGoal: "standard",
    attendancePlan: null,
    attendanceHistory: null,
    attendanceLeaves: null,
    seenBaseline: null,
    attendanceExamMarks: null,
    marksWantedAt: 0,
    attendanceResult: null,
    resultWantedAt: 0,
    resultReveal: null,
    lmsDeadlines: null,
    marksIncludeSkills: true,
    marksPart: "internals",
    gpaCalc: null,
    attendanceCourseInfo: null,
    forecastEnd: "",
    academicCalendar: "auto",
    rateNudge: null,
    updateInfo: null,
    updateDone: null,
    clubSeen: null,
    timeCapsule: null,
    founding: null,
  },
  (stored) => {
    isFounder = stored.founding?.founder === true;
    for (const key of Object.keys(SWITCH_DEFAULTS)) settings[key] = stored[key] !== false;
    useTheme(stored.theme);
    applyThemeMotion(settings.themeMotion);
    if (globalThis.CuimsNotices?.init) globalThis.CuimsNotices.init(stored.cuimsPageShapes || {});
    else if (globalThis.CuimsNotices) globalThis.CuimsNotices.initialShapes = stored.cuimsPageShapes || {};
    savedLogin = { uid: String(stored.uid || ""), password: String(stored.password || "") };
    uid.value = savedLogin.uid;
    password.value = savedLogin.password;
    syncLoginState();
    paintSwitches();
    attendance.snapshot = stored.attendanceSnapshot;
    attendance.status = stored.attendanceStatus;
    attendance.history = stored.attendanceHistory;
    attendance.pagesPausedUntil = Number(stored.pagesPausedUntil || 0);
    attendance.pagesPausedAt = Number(stored.pagesPausedAt || 0);
    attendance.tabLimitedAt = Number(stored.tabLimitedAt || 0);
    attendance.tabMenuOkAt = Number(stored.tabMenuOkAt || 0);
    leavesSaved = stored.attendanceLeaves;
    seen.stored = stored.seenBaseline;
    marks = { saved: stored.attendanceExamMarks, wantedAt: Number(stored.marksWantedAt || 0), includeSkills: stored.marksIncludeSkills !== false };
    grades = { saved: stored.attendanceResult, wantedAt: Number(stored.resultWantedAt || 0) };
    if (stored.resultReveal && typeof stored.resultReveal === "object") {
      resultReveal = normalizeReveal(stored.resultReveal);
    } else {
      const existingSem = globalThis.CuimsMarks?.latestSemester?.(grades.saved)?.sem || 0;
      resultReveal = normalizeReveal({ seenSem: existingSem });
      if (existingSem > 0) chrome.storage.local.set({ resultReveal });
    }
    marksUi.part = stored.marksPart === "gpa" || stored.marksPart === "result" ? stored.marksPart : "internals";
    courseInfo = stored.attendanceCourseInfo && typeof stored.attendanceCourseInfo === "object" ? stored.attendanceCourseInfo : null;
    if (stored.gpaCalc && typeof stored.gpaCalc === "object") {
      const list = (value) => (Array.isArray(value) ? value.filter((row) => row && typeof row === "object").slice(0, 16) : []);
      gpaCalc = { rows: list(stored.gpaCalc.rows), past: list(stored.gpaCalc.past), target: String(stored.gpaCalc.target ?? ""), edited: stored.gpaCalc.edited === true };
    }
    archivePredictionIfMatched();
    paintMarksDot();
    deadlines = stored.lmsDeadlines;
    attendance.lastAttemptAt = stored.attendanceLastAttemptAt;
    attendance.backoffUntil = stored.attendanceBackoffUntil;
    attendance.nextRefreshAt = refreshAt(stored.attendanceLastAttemptAt, stored.attendanceBackoffUntil);
    prefs = { goal: stored.attendanceGoal || "standard", plan: readPlan(stored.attendancePlan), end: String(stored.forecastEnd || ""), calendar: String(stored.academicCalendar || "auto") };
    if (calendarSelect) calendarSelect.value = prefs.calendar;
    // First run starts at Login; after that, wherever the student left off.
    const start = views[stored.popupView] ? stored.popupView : hasLogin() ? "attendance" : "login";
    showView(start, { remember: false });
    if (clubDot) clubDot.hidden = currentView === "club" || !globalThis.CuimsClub?.hasNews(stored, todayKey());
    setupRate(stored);
    setupUpdate(stored);
    paintRate();
  },
);
