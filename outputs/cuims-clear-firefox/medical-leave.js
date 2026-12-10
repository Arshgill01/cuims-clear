// Medical Leave without the guesswork.
//
// CUIMS's Medical Leave page asks for a From and a To date (no later than
// today), then Proceed checks them and opens the rest: the reason, the
// doctor's registration number, the certificate, a declaration and Save.
// What it never says is which days are worth it. A "File medical leave"
// card above the form lists the recent runs of days the student was absent
// in every class CUIMS marked (from the extension's class record), leaves
// out days already on leave, and says what approval would do to the overall
// figure. Picking one fills From and To; Proceed and everything after it
// stay with the student. Nothing is pressed for them.

(function (root) {
  const api = root.CuimsAttendance;
  const DAY = 86_400_000;
  const LOOKBACK_DAYS = 30;
  // Days with no marks between two absent days still join them (a weekend,
  // a holiday) when the gap is this short.
  const JOIN_GAP_DAYS = 3;

  const shiftKey = (key, days) => new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
  const gapDays = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

  // `history` is attendanceHistory.subjects, `apps` every duty and medical
  // leave application known (pending or approved ones cover their days),
  // `titles` code -> title. Answers runs, newest first:
  // { from, to, days, absent, bySubject: [{ code, title, count }] }.
  function absenceRuns({ history = {}, apps = [], todayKey, titles = {}, lookback = LOOKBACK_DAYS } = {}) {
    if (!todayKey) return [];
    const earliest = shiftKey(todayKey, -lookback);
    const covered = new Set(apps.filter((app) => app && app.state !== "rejected" && !(app.timings || []).length).flatMap((app) => app.days || []));
    const days = new Map();
    for (const [code, entry] of Object.entries(history || {})) {
      for (const [day, , kind] of entry?.marks || []) {
        if (day < earliest || day > todayKey) continue;
        const info = days.get(day) || { present: 0, absent: 0, leave: 0, bySubject: {} };
        if (kind === "a") {
          info.absent += 1;
          info.bySubject[code] = (info.bySubject[code] || 0) + 1;
        } else if (kind === "p") info.present += 1;
        else info.leave += 1;
        days.set(day, info);
      }
    }
    const marked = [...days.keys()].sort();
    const runs = [];
    let run = null;
    for (const day of marked) {
      const info = days.get(day);
      const whole = info.absent > 0 && info.present === 0 && !covered.has(day);
      if (!whole) {
        run = null;
        continue;
      }
      if (run && gapDays(run.to, day) <= JOIN_GAP_DAYS) {
        run.to = day;
        run.absent += info.absent;
        for (const [code, count] of Object.entries(info.bySubject)) run.counts[code] = (run.counts[code] || 0) + count;
      } else {
        run = { from: day, to: day, absent: info.absent, counts: { ...info.bySubject } };
        runs.push(run);
      }
    }
    return runs
      .map(({ counts, ...entry }) => ({
        ...entry,
        days: gapDays(entry.from, entry.to) + 1,
        bySubject: Object.entries(counts)
          .map(([code, count]) => ({ code, title: titles[code] || code, count }))
          .sort((left, right) => right.count - left.count || left.title.localeCompare(right.title)),
      }))
      .reverse();
  }

  // Overall attendance now, and if the run's absences were approved (an
  // approved medical leave drops those classes from the count).
  function ifApproved(snapshot, absent) {
    const subjects = snapshot?.subjects || [];
    const attended = subjects.reduce((sum, subject) => sum + (Number(subject.attended) || 0), 0);
    const delivered = subjects.reduce((sum, subject) => sum + (Number(subject.delivered) || 0), 0);
    if (!(delivered > 0)) return null;
    return { before: (attended / delivered) * 100, after: delivered - absent > 0 ? (attended / (delivered - absent)) * 100 : null };
  }

  // "2026-10-29" -> "10/29/2026", the text CUIMS's date pickers write.
  const pickerDate = (key) => `${key.slice(5, 7)}/${key.slice(8, 10)}/${key.slice(0, 4)}`;

  root.CuimsMedicalLeave = { absenceRuns, ifApproved, pickerDate, LOOKBACK_DAYS };

  // `window`, not `root`: in Firefox a content script's globalThis is its
  // sandbox, which is never the top window.
  if (typeof window === "undefined" || window.top !== window || !/\/frmStudentMedicalLeaveApply\.aspx$/i.test(location.pathname)) return;

  const $ = (id) => document.getElementById(id);
  const ids = { from: "txtFromDate", to: "txtToDate", proceed: "BtnVerifyML", form: "tdForm" };
  const short = (key) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${key}T00:00:00Z`));
  const range = (run) => (run.from === run.to ? short(run.from) : `${short(run.from)}–${short(run.to)}`);
  const pct = (value) => (value == null ? "—" : `${(Math.round(value * 10) / 10).toFixed(1)}%`);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  let stored = { attendanceHistory: null, attendanceSnapshot: null, attendanceLeaves: null };
  const state = { chosen: "", message: "", tone: "" };

  // Applications on this page's own history grid count too, so a leave filed
  // a minute ago is not offered again.
  function pageApps() {
    return [...document.querySelectorAll("#gvMlHistory tr")].map((row) => {
      const text = (id) => row.querySelector(`[id$="${id}"]`)?.textContent.trim() || "";
      const from = api.parseDateKey(text("lblFromDate"));
      const to = api.parseDateKey(text("lblToDate")) || from;
      const days = [];
      for (let day = from; day && day <= to && days.length < 62; day = shiftKey(day, 1)) days.push(day);
      const status = text("lblStatus");
      return { days, timings: [], state: /\bnot\s+(recommend|approv|sanction)|reject|disapprov|declin|cancel/i.test(status) ? "rejected" : /approv/i.test(status) ? "approved" : "pending" };
    }).filter((app) => app.days.length);
  }

  function plan() {
    const titles = {};
    for (const subject of stored.attendanceSnapshot?.subjects || []) titles[api.normCode(subject.code)] = subject.title;
    const apps = [...(stored.attendanceLeaves?.apps?.dl || []), ...(stored.attendanceLeaves?.apps?.ml || []), ...pageApps()];
    return absenceRuns({ history: stored.attendanceHistory?.subjects || {}, apps, todayKey: api.campusParts(new Date()).key, titles });
  }

  function render() {
    const anchor = $(ids.form);
    if (!anchor || !$(ids.from)) {
      document.querySelector(".cc-ml")?.remove();
      return;
    }
    const runs = plan();
    if (!runs.some((run) => run.from === state.chosen)) state.chosen = runs[0]?.from || "";
    const chosen = runs.find((run) => run.from === state.chosen);

    const card = el("section", "cc-dl cc-ml");
    card.dataset.ccOwn = "";
    card.setAttribute("aria-label", "File medical leave");
    const head = el("div", "cc-dl-head");
    const titles = el("div");
    titles.append(
      el("h2", "cc-dl-title", "File medical leave"),
      el("p", "cc-dl-lede", "Days you were absent in every class CUIMS marked, in the last 30 days, not on leave yet. Pick one and CUIMS Clear fills From and To below; you press Proceed, then add the reason, the doctor's registration number and the certificate, and Save."),
    );
    head.append(titles);
    card.append(head);

    if (!stored.attendanceHistory?.subjects) {
      card.append(el("p", "cc-dl-none", "No class record yet. Refresh attendance in the extension once, then come back."));
    } else if (!runs.length) {
      card.append(el("p", "cc-dl-none", "No whole days of absence in the last 30 days that aren't on leave already. You can still pick dates in CUIMS's form below."));
    } else {
      const row = el("div", "cc-dl-days");
      row.setAttribute("role", "radiogroup");
      row.setAttribute("aria-label", "Days");
      for (const run of runs.slice(0, 6)) {
        const chip = el("button", `cc-dl-day${run.from === state.chosen ? " is-on" : ""}`);
        chip.type = "button";
        chip.setAttribute("role", "radio");
        chip.setAttribute("aria-checked", String(run.from === state.chosen));
        chip.append(el("b", "", range(run)), el("span", "", `${run.days} ${run.days === 1 ? "day" : "days"} · ${run.absent} ${run.absent === 1 ? "class" : "classes"}`));
        chip.addEventListener("click", () => {
          Object.assign(state, { chosen: run.from, message: "", tone: "" });
          render();
        });
        row.append(chip);
      }
      card.append(row);
      if (chosen) {
        const list = el("ul", "cc-dl-lectures");
        list.setAttribute("aria-label", "Classes this covers");
        for (const subject of chosen.bySubject) {
          const item = el("li");
          const line = el("div", "cc-dl-lecture");
          line.append(el("b", "", String(subject.count)), el("span", "cc-dl-subject", subject.title), el("span", "cc-dl-state is-absent", subject.count === 1 ? "absent" : "absences"));
          item.append(line);
          list.append(item);
        }
        card.append(list);
        const effect = ifApproved(stored.attendanceSnapshot, chosen.absent);
        if (effect?.after != null) card.append(el("p", "cc-dl-lede", `If approved, overall ${pct(effect.before)} → ${pct(effect.after)}. CUIMS sets a minimum number of days; Proceed tells you if the range is too short.`));
      }
    }

    const foot = el("div", "cc-dl-foot");
    const action = el("button", "cc-dl-go", "Fill From and To");
    action.type = "button";
    action.disabled = !chosen;
    action.addEventListener("click", () => fill(chosen));
    const status = el("p", "cc-dl-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = state.message;
    if (state.tone) status.dataset.tone = state.tone;
    foot.append(action, status);
    card.append(foot);

    const old = document.querySelector(".cc-ml");
    if (old) old.replaceWith(card);
    else anchor.before(card);
  }

  function setDate(input, key) {
    input.value = pickerDate(key);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function fill(run) {
    if (!run) return;
    setDate($(ids.from), run.from);
    setDate($(ids.to), run.to);
    Object.assign(state, { tone: "good", message: `From ${range({ from: run.from, to: run.from })} to ${range({ from: run.to, to: run.to })} filled. Check them, press Proceed, then write the reason, the doctor's registration number, attach the certificate and Save.` });
    render();
    const proceed = $(ids.proceed);
    proceed?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    proceed?.focus({ preventScroll: true });
  }

  function start() {
    chrome.storage.local.get(stored, (values) => {
      stored = values;
      render();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !(changes.attendanceHistory || changes.attendanceSnapshot || changes.attendanceLeaves)) return;
      for (const key of Object.keys(stored)) if (changes[key]) stored[key] = changes[key].newValue || null;
      render();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})(globalThis);
