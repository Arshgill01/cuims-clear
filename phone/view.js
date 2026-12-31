// The phone's screens as escaped HTML. No state and no events: app.js wires.

(function (root) {
  const api = root.CuimsPhone || (root.CuimsPhone = {});
  const A = root.CuimsAttendance;
  const esc = A.escapeHtml;
  const DAY = 86_400_000;

  const dated = (dayN, options) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(dayN * DAY));
  const plural = (count, noun, many = `${noun}s`) => `${count} ${count === 1 ? noun : many}`;
  const span = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`);
  const clock = (minutes) => `${A.formatClock(minutes)}<small>${minutes < 720 ? "am" : "pm"}</small>`;
  const SLASH = `<span class="slash" aria-hidden="true"><i></i><i></i></span>`;

  const VERDICT = { "can-skip": ["good", "Can skip"], "make-up": ["warn", "Can make up"], attend: ["bad", "Attend"] };
  const MARK = { present: "Present", absent: "Absent", leave: "On leave", pending: "Not marked yet" };

  function hero(model) {
    const { live, next, isToday, minutes } = model;
    const place = (block, when) => `
      <section class="hero">
        <p class="hero-when">${when}</p>
        <p class="hero-room${block.room.length > 8 ? " long" : ""}">${esc(block.room || "No room listed")}</p>
        <p class="hero-what">${esc(block.title)} <span>${esc(block.kindName)}</span></p>
        ${live && block === live ? `<div class="hero-bar" aria-hidden="true"><i style="width:${Math.round(((minutes - block.start) / (block.end - block.start)) * 100)}%"></i></div>` : ""}
      </section>`;
    if (live) return place(live, `<b>Now</b> · ends in ${span(live.end - minutes)}`);
    if (isToday && next) return place(next, `<b>Next</b> · in ${span(next.start - minutes)}`);
    if (isToday && model.blocks.length) return `<section class="hero"><p class="hero-room word">Done for today</p></section>`;
    if (model.off) return `<section class="hero"><p class="hero-when"><b>No classes</b></p><p class="hero-room word">${esc(model.off.label)}</p>${model.resumes ? `<p class="hero-what">Classes start ${dated(model.resumes, { weekday: "long", day: "numeric", month: "long" })}</p>` : ""}</section>`;
    if (!next) return `<section class="hero"><p class="hero-room word">No classes</p></section>`;
    return place(next, `<b>First class</b> · ${A.formatClock(next.start)}`);
  }

  function block(item) {
    const past = item.state === "past";
    const [tone, word] = past ? [item.mark === "present" ? "good" : item.mark === "absent" ? "bad" : "none", MARK[item.mark]] : VERDICT[item.verdict] || ["none", ""];
    const body = `
        <b>${esc(item.title)}</b>
        <span class="block-line"><span>${esc([item.room, item.kindName].filter(Boolean).join(" · "))}</span>${word ? `<span class="verdict ${tone}">${item.skipping ? "Skipping" : word}</span>` : ""}</span>`;
    const time = `<span class="time">${clock(item.start)}<span>to ${A.formatClock(item.end)}</span></span>`;
    if (past || !item.open.length) return `<li class="row ${item.state}">${time}<div class="block">${body}</div></li>`;
    return `<li class="row ${item.state}">${time}<button type="button" class="block" data-skip="${esc(item.open.join(","))}" aria-pressed="${item.skipping}">${SLASH}${body}</button></li>`;
  }

  function timeline(model) {
    const out = [];
    model.blocks.forEach((item, i) => {
      const gap = i ? item.start - model.blocks[i - 1].end : 0;
      if (gap > 0) out.push(`<li class="gap"><span class="time"></span><span>${span(gap)} free</span></li>`);
      out.push(block(item));
    });
    return out.length ? `<ol class="line">${out.join("")}</ol>` : "";
  }

  const change = (label, entry) => `<li><span>${esc(label)}</span><b>${A.formatPercent(entry.from)}</b><i aria-hidden="true">→</i><b class="${entry.below ? "bad" : "good"}">${A.formatPercent(entry.to)}</b></li>`;

  function impact(model) {
    const { impact: result } = model;
    if (!result) return "";
    const [tone, word] = { safe: ["good", "You can skip this"], "make-up": ["warn", "Under your goal for now. You can still make it up"], over: ["bad", "Too many. You can’t get back to your goal"] }[result.state];
    return `
      <section class="impact" aria-live="polite">
        <div class="impact-top"><p class="${tone}">${word}</p><button type="button" class="quiet" data-clear-plan>Clear</button></div>
        <ul>${result.subjects.map((entry) => change(entry.title, entry)).join("")}${result.overall ? change("Overall", result.overall) : ""}</ul>
      </section>`;
  }

  function today(model) {
    const open = model.blocks.filter((item) => item.open.length);
    const strip = model.strip.map((entry) => `
      <button type="button" role="tab" data-day="${entry.key}" aria-selected="${entry.chosen}" class="${entry.off ? "off" : ""}${entry.planned ? " planned" : ""}"
        aria-label="${dated(entry.day, { weekday: "long", day: "numeric", month: "long" })}, ${entry.off ? esc(entry.off.label) : plural(entry.count, "class", "classes")}">
        <span>${entry.today ? "Today" : dated(entry.day, { weekday: "short" })}</span><b>${dated(entry.day, { day: "numeric" })}</b><i aria-hidden="true">${entry.off ? "off" : entry.count || "–"}</i>
      </button>`).join("");
    return `
      <div class="strip" role="tablist" aria-label="Day">${strip}</div>
      ${hero(model)}
      ${open.length && !model.learned ? `<p class="hint">Swipe a class away to see what skipping it costs. Tapping works too.</p>` : ""}
      ${timeline(model)}
      ${impact(model)}`;
  }

  function meter(percent, tone, goal) {
    return `<span class="meter ${tone}" aria-hidden="true"><i style="width:${Math.min(100, percent || 0)}%"></i><em style="left:${goal * 100}%"></em></span>`;
  }

  function attendance(data, now, goal) {
    const view = A.buildAnalytics(data.snapshot, now, { goal, calendar: data.calendar });
    const { overall } = view;
    if (!view.subjects.length) return `<section class="hero"><p class="hero-room word">No subjects yet</p><p class="hero-what">CUIMS hasn’t listed this semester’s attendance.</p></section>`;
    const rows = view.subjects.map((row) => {
      const waiting = row.leave.pending.dl + row.leave.pending.ml;
      return `
        <li class="subject">
          <details>
            <summary>
              <span class="subject-top"><b>${esc(row.title)}</b><strong class="${row.tone}">${A.formatPercent(row.percent)}</strong></span>
              ${meter(row.percent, row.tone, view.goal.subject)}
              <span class="subject-line"><span>${esc(row.line)}</span><span>${row.attended}/${row.delivered}</span></span>
            </summary>
            <dl>
              <div><dt>Duty leave left</dt><dd>${row.leave.vdlLeft} of ${A.VDL_PER_SUBJECT}</dd></div>
              ${waiting ? `<div><dt>Leave waiting</dt><dd>${plural(waiting, "class", "classes")}${row.ifApproved != null ? `, ${A.formatPercent(row.ifApproved)} if approved` : ""}</dd></div>` : ""}
              <div><dt>Code</dt><dd>${esc(row.code)}</dd></div>
            </dl>
          </details>
        </li>`;
    }).join("");
    return `
      <section class="hero">
        <p class="hero-when"><b>Overall</b> · ${overall.attended} of ${overall.delivered} classes</p>
        <p class="hero-room">${A.formatPercent(overall.percent)}</p>
        <p class="hero-what">${esc(overall.line)}</p>
      </section>
      <div class="switch" role="group" aria-label="Your goal">
        ${Object.values(A.GOALS).map((entry) => `<button type="button" data-goal="${entry.id}" aria-pressed="${entry.id === view.goal.id}">${esc(entry.label)}</button>`).join("")}
      </div>
      <ul class="subjects">${rows}</ul>`;
  }

  function ahead(data, now) {
    const today = A.dayNumber(A.campusParts(now).key);
    const titleOf = (code) => data.snapshot.subjects.find((subject) => A.normCode(subject.code) === A.normCode(code))?.title || code;
    const exams = data.snapshot.exams.map((exam) => ({ ...exam, dayN: A.dayNumber(exam.day) })).filter((exam) => exam.dayN >= today).sort((a, b) => a.dayN - b.dayN);
    const groups = root.CuimsDeadlines.group(data.deadlines, now.getTime());
    const inDays = (days) => (days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days`);
    const first = exams[0];
    return `
      ${first ? `<section class="hero"><p class="hero-when"><b>${esc(first.type)}</b> · first paper ${dated(first.dayN, { weekday: "short", day: "numeric", month: "short" })}</p><p class="hero-room">${inDays(first.dayN - today)}</p><p class="hero-what">${esc(titleOf(first.code))}</p></section>` : ""}
      ${groups.length ? `<h2>Due on the LMS</h2><ul class="due">${groups.map((entry) => entry.items.map((item) => `<li class="${entry.id}"><span><b>${esc(item.name)}</b><span>${esc([item.course, item.kind].filter(Boolean).join(" · "))}</span></span><time>${esc(root.CuimsDeadlines.relative(item.due, now.getTime()))}</time></li>`).join("")).join("")}</ul>` : ""}
      ${exams.length ? `<h2>Exams</h2><ul class="exams">${exams.map((exam) => `<li><span class="exam-day"><b>${dated(exam.dayN, { day: "numeric" })}</b>${dated(exam.dayN, { month: "short" })}</span><span><b>${esc(titleOf(exam.code))}</b><span>${esc([exam.type, exam.time].filter(Boolean).join(" · "))}</span></span></li>`).join("")}</ul>` : ""}
      ${!exams.length && !groups.length ? `<section class="hero"><p class="hero-room word">Nothing coming up</p><p class="hero-what">No exams or LMS deadlines in your last update.</p></section>` : ""}`;
  }

  const paste = (note) => `
      <form class="paste" data-paste>
        <label for="code">Code or link from the extension</label>
        <div><input id="code" name="code" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste it here"><button type="submit" class="primary">Load</button></div>
        <p role="status">${esc(note || "")}</p>
      </form>`;

  function you(data, state) {
    const { gpa } = data;
    return `
      ${gpa ? `<section class="hero"><p class="hero-when"><b>CGPA</b>${gpa.sgpa ? ` · semester ${gpa.sem}: ${gpa.sgpa.toFixed(2)} SGPA` : ""}</p><p class="hero-room">${gpa.cgpa.toFixed(2)}</p></section>` : ""}
      <h2>Update</h2>
      ${paste(state.note)}
      <button type="button" class="wide" data-show-qr aria-expanded="${Boolean(state.qr)}">${state.qr ? "Hide the code" : "Move this to another phone"}</button>
      ${state.qr ? `<div class="qr-card">${state.qr}<p>Scan it with the other phone’s camera. It holds your classes, attendance and exams, so only show it to your own phone.</p></div>` : ""}
      ${state.homeScreen ? `<h2>Put it on your Home Screen</h2>
      <ol class="steps"><li>Copy your code.</li><li>Press Share, then Add to Home Screen.</li><li>If it opens empty, paste the code there once.</li></ol>
      <button type="button" class="wide" data-copy>Copy my code</button>` : ""}
      <h2>Theme</h2>
      <div class="themes" role="group" aria-label="Theme">${root.CuimsThemes.list.filter((entry) => !entry.founders).map((entry) => {
        const t = root.CuimsThemes.tokens(entry.id);
        return `<button type="button" data-theme-id="${entry.id}" aria-pressed="${entry.id === state.theme}" style="--c:${t.canvas};--i:${t.ink};--a:${t.accent}"><i aria-hidden="true"></i>${esc(entry.name)}</button>`;
      }).join("")}</div>
      <h2>This phone</h2>
      <dl class="check">${state.checks.map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
      <button type="button" class="wide danger" data-forget>Delete everything on this phone</button>
      <p class="fine">Your data stays on this phone. There is no server behind this app. Independent and student-built, not affiliated with Chandigarh University.</p>`;
  }

  function welcome(state) {
    return `
      <section class="welcome">
        <svg class="mark" viewBox="0 0 96 96" aria-hidden="true"><rect width="96" height="96" rx="22"/><path d="M24 67 42 29h13L37 67H24Zm24 0 18-38h13L61 67H48Z"/></svg>
        <h1>Which room?<br>Can I skip it?</h1>
        <p>${state.installed ? "iPhone keeps this app apart from your browser. Paste the code you copied there, once." : "Your classes, attendance and exams, on your phone and without signal."}</p>
        <button type="button" class="primary wide" data-sample>Try it with a sample student</button>
        ${paste(state.note)}
      </section>`;
  }

  Object.assign(api, { views: { today, attendance, ahead, you, welcome } });
})(globalThis);
