// Markup for the Attendance tab's "Since you last looked" and "Worth
// checking" cards (insights-model.js). Every string is escaped.

(function (root) {
  const api = root.CuimsInsights || (root.CuimsInsights = {});
  const A = () => root.CuimsAttendance;
  const esc = (value) => A().escapeHtml(value);
  const MAX_CHANGES = 6;

  const DAY_FMT = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  const SHORT_FMT = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });
  const dayLabel = (key, year = false) => `${DAY_FMT.format(new Date(`${key}T00:00:00Z`))}${year ? ` ${key.slice(0, 4)}` : ""}`;
  const clock12 = (minutes) => `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${minutes < 720 ? "AM" : "PM"}`;

  // "25 Sep" or "14–18 Sep", from the application in the current leave read.
  function leaveDays(app) {
    const days = app?.days || [];
    if (!days.length) return "";
    const short = (key) => SHORT_FMT.format(new Date(`${key}T00:00:00Z`));
    return days.length === 1 ? short(days[0]) : `${short(days[0])}–${short(days.at(-1))}`;
  }

  function classLine(item) {
    const parts = [];
    if (item.added) {
      const n = item.added;
      const how = n === 1 ? (item.present ? "present" : "absent") : !item.absent ? "all present" : !item.present ? "all absent" : `${item.present} present, ${item.absent} absent`;
      parts.push(`${n} ${n === 1 ? "class" : "classes"}, ${how}`);
    }
    if (item.excused) parts.push(`${item.excused} excused`);
    if (!parts.length) parts.push("counts corrected");
    const move = item.before != null && item.after != null && A().formatPercent(item.before) !== A().formatPercent(item.after) ? ` · ${A().formatPercent(item.before)} → ${A().formatPercent(item.after)}` : "";
    return `${parts.join(" · ")}${move}`;
  }

  function changeRow(item, leaves) {
    if (item.type === "result") {
      return `<li class="is-good"><strong>Semester ${esc(String(item.sem))} result posted</strong> <button type="button" class="text-button" data-goto="marks">Open Marks</button></li>`;
    }
    if (item.type === "leave") {
      const app = [...(leaves?.apps?.dl || []), ...(leaves?.apps?.ml || [])].find((entry) => entry.id === item.id);
      const what = item.kind === "ml" ? "Medical leave" : "Duty leave";
      const when = leaveDays(app);
      const verdict = item.state === "approved" ? "approved" : "not approved";
      return `<li class="is-${item.state === "approved" ? "good" : "bad"}"><strong>${esc(what)}${when ? ` for ${esc(when)}` : ""}</strong> ${esc(verdict)}</li>`;
    }
    if (item.type === "marks") {
      const figure = `${esc(String(item.got))}/${esc(String(item.max))}`;
      return `<li><strong>${esc(item.title)}</strong> ${esc(item.name)} ${item.updated ? "changed to" : "posted,"} ${figure}</li>`;
    }
    const tone = item.absent && !item.present ? " is-bad" : item.present && !item.absent ? " is-good" : "";
    return `<li class="${tone.trim()}"><strong>${esc(item.title)}</strong> ${esc(classLine(item))}</li>`;
  }

  // `items` from changes(); `since` the baseline's time.
  function renderChanges(items, { since = 0, leaves = null, now = new Date() } = {}) {
    if (!items?.length) return "";
    const shown = items.slice(0, MAX_CHANGES);
    const more = items.length - shown.length;
    return `<section class="leave insight" aria-label="Since you last looked">
      <div class="section-head"><span class="section-label">Since you last looked</span><span class="section-meta">${since ? esc(A().ago(since, now)) : ""}</span></div>
      <ul class="insight-list">${shown.map((item) => changeRow(item, leaves)).join("")}</ul>
      <div class="insight-foot">${more > 0 ? `<span class="section-meta">+${more} more</span>` : "<span></span>"}<button type="button" class="text-button" data-insights-done>Got it</button></div>
    </section>`;
  }

  // The list as a student would send it to a teacher or mentor.
  function suspectText(list, { codes = {} } = {}) {
    return list
      .map((item) => {
        const when = `${dayLabel(item.day, true)}${item.start >= 0 ? `, ${clock12(item.start)}` : ""}`;
        const code = codes[item.code] || "";
        const reason = api.reasonText(item).replace(/\byour\b/g, "my");
        return `${when}, ${item.title}${code && code !== item.title ? ` (${code})` : ""}: ${reason}`;
      })
      .join("\n");
  }

  function renderSuspects(list) {
    if (!list?.length) return "";
    const rows = list
      .map((item) => `<li><span class="insight-when">${esc(dayLabel(item.day))}${item.start >= 0 ? ` · ${esc(A().formatClock(item.start))}` : ""}</span><strong>${esc(item.title)}</strong><span class="insight-why">${esc(api.reasonText(item))}</span></li>`)
      .join("");
    return `<details class="leave insight insight-checks" data-keep="insight-checks">
      <summary><span class="section-label">Worth checking</span><span class="section-meta">${list.length} ${list.length === 1 ? "mark" : "marks"}</span></summary>
      <ul class="insight-list">${rows}</ul>
      <p class="insight-note">From the class record CUIMS Clear keeps. If one is wrong, your teacher or mentor can correct it on CUIMS.</p>
      <button type="button" class="text-button" data-insights-copy>Copy list</button>
    </details>`;
  }

  api.renderChanges = renderChanges;
  api.renderSuspects = renderSuspects;
  api.suspectText = suspectText;
  api.classLine = classLine;
})(globalThis);
