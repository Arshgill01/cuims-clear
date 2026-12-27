// The Due tab: LMS deadlines grouped by when (deadlines-model.js). Every
// string is escaped.

(function (root) {
  const api = root.CuimsDeadlines || (root.CuimsDeadlines = {});
  const esc = (value) => root.CuimsAttendance.escapeHtml(value);

  let whenFormat = null;
  const when = (ms) => {
    whenFormat ||= new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hourCycle: "h12" });
    return whenFormat.format(new Date(ms));
  };

  function item(event, now) {
    const meta = [event.course || event.code, event.kind].filter(Boolean).join(" · ");
    const late = event.due < now.getTime();
    return `<li class="due-item${late ? " is-late" : ""}">
      <a class="due-name" href="${esc(event.url)}" target="_blank" rel="noreferrer">${esc(event.name)}${event.verb ? ` <span class="due-verb">${esc(event.verb)}</span>` : ""}<span aria-hidden="true"> ↗</span></a>
      <span class="due-when"><b>${esc(api.relative(event.due, now.getTime()))}</b> ${esc(when(event.due))}</span>
      ${meta ? `<span class="due-meta">${esc(meta)}</span>` : ""}
    </li>`;
  }

  function toolbar(saved, now) {
    const note = saved?.working ? "Reading the LMS…" : saved?.savedAt ? `Read ${root.CuimsAttendance.ago(saved.savedAt, now)} from the LMS` : "";
    return `<div class="attendance-bar">
      <p class="attendance-note" role="status" aria-live="polite">${esc(note)}</p>
      <button type="button" class="refresh-button" data-deadlines-refresh${saved?.working ? " disabled" : ""}>${saved?.working ? "Reading…" : "Refresh"}</button>
    </div>`;
  }

  function notice(saved) {
    if (saved?.working) return "";
    if (saved?.state === "signed-out") return `<p class="attendance-info" role="status">The LMS session has ended. Use Open LMS above; deadlines load as soon as an LMS page opens.</p>`;
    if (saved?.state === "error") return `<p class="attendance-error" role="status">${saved.error ? `The LMS did not answer with deadlines (${esc(saved.error)}).` : "Could not reach the LMS. Check your connection."} Try again in a minute.</p>`;
    return "";
  }

  // `saved` is lmsDeadlines.
  function render(saved, { now = new Date() } = {}) {
    const events = Array.isArray(saved?.events) ? saved.events : null;
    if (!events) {
      return `<div class="attendance-empty">
        <p>Assignments due and quizzes closing across every LMS course, from the LMS's own Timeline. Reads when you open this tab, or for free while an LMS page is open.</p>
        <button type="button" class="save-button" data-deadlines-refresh${saved?.working ? " disabled" : ""}>${saved?.working ? "Reading…" : "Read deadlines"}</button>
        ${notice(saved)}
      </div>`;
    }
    const groups = api.group(events, now.getTime());
    const future = events.filter((event) => event.due > now.getTime()).length;
    return `${toolbar(saved, now)}
      ${notice(saved)}
      ${groups.length
        ? groups.map((group) => `<section class="due-group is-${group.id}" aria-label="${esc(group.label)}">
            <div class="section-head"><span class="section-label">${esc(group.label)}</span><span class="section-meta">${group.items.length}</span></div>
            <ul class="due-list">${group.items.map((event) => item(event, now)).join("")}</ul>
          </section>`).join("")
        : `<p class="attendance-info">Nothing due on the LMS right now.</p>`}
      ${future ? `<button type="button" class="text-button due-ics" data-deadlines-ics>Add ${future} to calendar (.ics)</button>` : ""}
      <p class="attendance-foot">From the LMS's Timeline. Work drops off once the LMS records your submission; an item stays under Overdue while the LMS still accepts it.</p>`;
  }

  api.render = render;
})(globalThis);
