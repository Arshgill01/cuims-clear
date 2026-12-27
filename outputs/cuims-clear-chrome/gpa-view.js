// The Marks tab's GPA half: an SGPA and CGPA calculator on CU's ten-point
// letters. This semester's subjects come from what the extension already
// read (Marks View, else the attendance report) and the semesters before it
// from CUIMS's Result page, or from what the student types. Nothing here
// makes a request; the figures come from marks-model.js. Every string is
// escaped.
//
// `calc` is what the student typed (storage gpaCalc):
//   { rows: [{ title, code, credits, grade }], past: [{ sgpa, credits }], target, edited }
// Until the first edit the rows follow the subjects read from CUIMS.

(function (root) {
  const api = root.CuimsAttendance || (root.CuimsAttendance = {});
  const M = root.CuimsMarks;
  const esc = (value) => api.escapeHtml(value);
  const gpa = (value) => (value == null || !Number.isFinite(value) ? "—" : (Math.round(value * 100) / 100).toFixed(2));
  const credits = (value) => M.round2(value);
  const BLANK_ROWS = 4;

  function plural(count, noun) {
    return `${count} ${noun}${count === 1 ? "" : "s"}`;
  }

  const MY_COURSES_URL = "https://students.cuchd.in/frmMyCourse.aspx";
  const codeKey = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

  // The rows on screen: typed ones once edited, else this session's subjects.
  // A row with no credits typed takes its course's credits from the lecture
  // plan, when the My Courses page has read it (`credits`: code -> credit).
  function gpaRows(calc, result, subjectLists, credits = {}) {
    let rows;
    if (calc?.edited && Array.isArray(calc.rows)) rows = calc.rows;
    else {
      const seeded = M.gpaSeed(result, subjectLists);
      rows = seeded.length ? seeded : Array.from({ length: BLANK_ROWS }, () => ({ title: "", code: "", credits: "", grade: "" }));
    }
    return rows.map((row) => {
      const known = credits[codeKey(row.code)];
      const allowAutofill = !calc?.edited || row.credits === undefined;
      return allowAutofill && !String(row.credits ?? "").trim() && row.code && known != null ? { ...row, credits: String(known), fromPlan: true } : row;
    });
  }

  // Everything the figures need, worked out once.
  function gpaParts(calc, result, subjectLists, credits) {
    const rows = gpaRows(calc, result, subjectLists, credits);
    const semester = M.sgpaOf(rows);
    const past = M.pastOf(result, calc?.past || []);
    const outlook = M.gpaOutlook(past, semester, calc?.target ?? "");
    return { rows, semester, past, outlook };
  }

  // Internals | Result | GPA, above the Marks tab.
  function marksPartSwitch(part, { resultDot = false } = {}) {
    const option = (value, label, dot = false) =>
      `<button type="button" role="radio" data-marks-part="${value}" aria-checked="${part === value}">${label}${dot ? '<span class="mk-part-dot" aria-hidden="true"></span><span class="sr-only">, new</span>' : ""}</button>`;
    return `<div class="goal mk-part" role="radiogroup" aria-label="Marks">${option("internals", "Internals")}${option("result", "Result", resultDot)}${option("gpa", "GPA")}</div>`;
  }

  // On the Internals half: the CGPA in one line, and the way to the calculator.
  // When a fresh result is still sealed, hide its CGPA until unsealed.
  function gpaTeaser(result, { sealed = false } = {}) {
    const past = sealed ? { source: "none" } : M.pastOf(result);
    const figure = past.source === "cuims" ? `<b>${esc(gpa(past.cgpa))}</b> CGPA` : "SGPA &amp; CGPA";
    return `<button type="button" class="gpa-teaser" data-marks-part="gpa">
      <span>${figure}</span><span class="gpa-teaser-go">GPA calculator <span aria-hidden="true">→</span></span>
    </button>`;
  }

  function hero(parts) {
    const { semester, past, outlook } = parts;
    const has = semester.sgpa != null;
    const range = has
      ? `over ${credits(semester.credits)} credits · ${plural(semester.counted, "subject")}`
      : "Give each subject its credits and the grade you expect";
    const change = outlook.change == null ? "" : `${outlook.change >= 0 ? "+" : "−"}${Math.abs(Math.round(outlook.change * 100) / 100).toFixed(2)}`;
    const verdict = outlook.after != null && past.credits > 0
      ? `<div class="fc-verdict gpa-verdict">
          <span class="gpa-verdict-label">CGPA after</span>
          <strong>${esc(gpa(outlook.after))}</strong>
          <span>${esc(change ? `${change} from ${gpa(past.cgpa)}` : "")}</span>
        </div>`
      : past.credits > 0
        ? `<div class="fc-verdict gpa-verdict"><span class="gpa-verdict-label">CGPA now</span><strong>${esc(gpa(past.cgpa))}</strong><span>${esc(`${credits(past.credits)} credits`)}</span></div>`
        : "";
    const label = has
      ? `SGPA this semester ${gpa(semester.sgpa)} over ${credits(semester.credits)} credits${outlook.after != null && past.credits > 0 ? `; CGPA after it ${gpa(outlook.after)}` : ""}.`
      : "SGPA this semester: not worked out yet.";
    return `<section class="fc-hero gpa-hero is-${has ? (semester.sgpa >= 6 ? "good" : semester.sgpa >= 5 ? "risk" : "low") : "none"}" aria-label="${esc(label)}">
      <div class="fc-hero-top" data-gpa-out="hero">
        <div class="fc-hero-figure">
          <p class="fc-eyebrow">SGPA this semester</p>
          <p class="fc-big">${esc(gpa(semester.sgpa))}</p>
          <p class="fc-range">${esc(range)}</p>
        </div>
        ${verdict}
      </div>
    </section>`;
  }

  function gradeSelect(row, index) {
    const chosen = String(row.grade || "").toUpperCase();
    const options = M.GRADE_SCALE.map((letter) => `<option value="${letter}"${chosen === letter ? " selected" : ""}>${letter}  ·  ${M.gradePoints(letter)}</option>`).join("");
    return `<select id="gpa-r${index}-grade" class="gpa-grade" data-gpa-row="${index}" data-gpa-field="grade" aria-label="Grade${row.title ? ` in ${esc(row.title)}` : ""}">
      <option value=""${chosen && M.GRADE_SCALE.includes(chosen) ? "" : " selected"}>Grade</option>${options}
    </select>`;
  }

  function subjectRow(row, index) {
    const name = row.title ? ` in ${esc(row.title)}` : ` for subject ${index + 1}`;
    return `<li class="gpa-row">
      <input id="gpa-r${index}-title" type="text" class="gpa-title" data-gpa-row="${index}" data-gpa-field="title" value="${esc(row.title || "")}" placeholder="Subject ${index + 1}" maxlength="80" autocomplete="off" spellcheck="false" aria-label="Subject ${index + 1} name"${row.code ? ` title="${esc(row.code)}"` : ""} />
      <input id="gpa-r${index}-credits" type="text" class="gpa-num${row.fromPlan ? " is-from-plan" : ""}" data-gpa-row="${index}" data-gpa-field="credits" value="${esc(row.credits ?? "")}" placeholder="—" inputmode="decimal" maxlength="4" autocomplete="off" aria-label="Credits${name}"${row.fromPlan ? ' title="From the course\'s lecture plan on CUIMS"' : ""} />
      ${gradeSelect(row, index)}
      <button type="button" class="gpa-remove" data-gpa-remove="${index}" aria-label="Remove subject ${index + 1}${row.title ? ` (${esc(row.title)})` : ""}">×</button>
    </li>`;
  }

  function semesterCard(parts, calc, state = {}) {
    const { rows, semester } = parts;
    const missing = rows.some((row) => row.code && !String(row.credits ?? "").trim());
    const fromPlan = rows.some((row) => row.fromPlan);
    const note = semester.partial
      ? `${plural(semester.partial, "subject")} still ${semester.partial === 1 ? "needs" : "need"} both credits and a grade to count.`
      : semester.counted
        ? `${credits(semester.points)} grade points over ${credits(semester.credits)} credits.`
        : "Grades are your guess until results are out.";
    const plansHtml = missing
      ? `<a class="text-button" href="${MY_COURSES_URL}" target="_blank" rel="noreferrer">Get credits from My Courses<span aria-hidden="true"> ↗</span></a> Each course's lecture plan on CUIMS states them; the page there reads them in.`
      : fromPlan
        ? "Credits from each course's lecture plan on CUIMS."
        : "";
    return `<section class="leave gpa-card" aria-label="This semester">
      <div class="section-head"><span class="section-label">This semester</span><span data-gpa-out="reset">${calc?.edited ? `<button type="button" class="text-button" data-gpa-reset>Start over</button>` : ""}</span></div>
      <div class="gpa-row gpa-head" aria-hidden="true"><span>Subject</span><span>Credits</span><span>Grade</span><span></span></div>
      <ol class="gpa-rows">${rows.map(subjectRow).join("")}</ol>
      <button type="button" class="text-button gpa-add" data-gpa-add>+ Add subject</button>
      <p class="gpa-note" data-gpa-out="note">${esc(note)}</p>
      <p class="gpa-note gpa-plans" data-gpa-out="plans"${plansHtml ? "" : " hidden"}>${plansHtml}</p>
    </section>`;
  }

  function aimCard(parts, calc) {
    const { past, outlook, semester } = parts;
    let line;
    if (!(past.credits > 0)) line = "Add the semesters before this one below to plan a CGPA.";
    else if (!(semester.typedCredits > 0)) line = "Type this semester's credits above to plan a CGPA.";
    else if (!outlook.need) line = `Type a CGPA up to 10. Now ${gpa(past.cgpa)}.`;
    else if (!outlook.need.reach) line = `Out of reach this semester: it would take an SGPA of ${gpa(outlook.need.sgpa)} over ${credits(outlook.need.over)} credits.`;
    else line = `needs an SGPA of ${gpa(outlook.need.sgpa)} over ${credits(outlook.need.over)} credits.`;
    const tone = outlook.need ? (outlook.need.reach ? (outlook.need.sgpa > 9 ? "tight" : "high") : "low") : "none";
    return `<section class="leave gpa-card gpa-aim" aria-label="Aim for a CGPA">
      <div class="section-head"><span class="section-label">Aim</span></div>
      <label class="gpa-aim-row">
        <span>CGPA of</span>
        <input id="gpa-target" type="text" class="gpa-num" data-gpa-field="target" value="${esc(calc?.target ?? "")}" placeholder="${esc(past.cgpa != null ? gpa(Math.min(10, Math.ceil((past.cgpa + 0.01) * 4) / 4)) : "8.00")}" inputmode="decimal" maxlength="5" autocomplete="off" />
      </label>
      <p class="gpa-need is-${tone}" data-gpa-out="need">${esc(line)}</p>
    </section>`;
  }

  // The semesters before this one: CUIMS's Result, or typed ones.
  function pastCard(parts, calc, result, state) {
    const { past } = parts;
    const ask = state.hasLogin === false
      ? ""
      : `<button type="button" class="text-button" data-result-refresh${state.working ? " disabled" : ""}>${result?.savedAt ? "Read again" : "Read from CUIMS"}</button>`;
    const waiting = state.resultWaiting && !state.working ? `<p class="gpa-note">Result loads a minute after your last CUIMS page; it fills in here by itself.</p>` : "";
    if (past.source === "cuims") {
      const bars = past.semesters
        .map((semester) => `<li><span class="mk-sem-bar" style="height:${Math.max(6, Math.min(100, (semester.sgpa ?? 0) * 10)).toFixed(0)}%"></span><b>${esc(gpa(semester.sgpa))}</b><span>S${esc(String(semester.sem ?? ""))}</span></li>`)
        .join("");
      return `<section class="leave mk-grades gpa-card" aria-label="Grades">
        <div class="section-head"><span class="section-label">So far, from CUIMS</span><span class="section-meta">${result.savedAt ? `read ${esc(api.ago(result.savedAt, state.now || new Date()))}` : ""}</span></div>
        <div class="mk-grades-top">
          <p class="mk-cgpa"><span>CGPA</span><b>${esc(gpa(past.cgpa))}</b><small>${esc(`${credits(past.credits)} credits`)}</small></p>
          ${bars ? `<ol class="mk-sems" aria-label="SGPA by semester">${bars}</ol>` : ""}
        </div>
        ${waiting}
        ${ask}
      </section>`;
    }
    const typedRows = calc?.past?.length ? calc.past : [{ sgpa: "", credits: "" }];
    const rows = typedRows
      .map((row, index) => `<li class="gpa-row gpa-past-row">
        <span class="gpa-sem">Sem ${index + 1}</span>
        <input id="gpa-p${index}-sgpa" type="text" class="gpa-num" data-gpa-past="${index}" data-gpa-field="sgpa" value="${esc(row.sgpa ?? "")}" placeholder="SGPA" inputmode="decimal" maxlength="5" autocomplete="off" aria-label="Semester ${index + 1} SGPA" />
        <input id="gpa-p${index}-credits" type="text" class="gpa-num" data-gpa-past="${index}" data-gpa-field="credits" value="${esc(row.credits ?? "")}" placeholder="Credits" inputmode="decimal" maxlength="4" autocomplete="off" aria-label="Semester ${index + 1} credits" />
        <button type="button" class="gpa-remove" data-gpa-past-remove="${index}" aria-label="Remove semester ${index + 1}">×</button>
      </li>`)
      .join("");
    const summary = past.credits > 0 ? `CGPA ${gpa(past.cgpa)} over ${credits(past.credits)} credits.` : "Each earlier semester's SGPA and credits; the CGPA weighs them by credits.";
    return `<section class="leave gpa-card" aria-label="Semesters before this one">
      <div class="section-head"><span class="section-label">Before this semester</span>${ask}</div>
      <ol class="gpa-rows">${rows}</ol>
      ${typedRows.length < 12 ? `<button type="button" class="text-button gpa-add" data-gpa-past-add>+ Add semester</button>` : ""}
      <p class="gpa-note" data-gpa-out="past">${esc(summary)}</p>
      ${result?.savedAt && !waiting ? `<p class="gpa-note">CUIMS has no graded semester yet.</p>` : waiting}
    </section>`;
  }

  // The whole GPA half. `state`: working, resultWaiting, hasLogin, now.
  function renderGpa(calc, result, subjectLists, state = {}) {
    const parts = gpaParts(calc, result, subjectLists, state.credits || {});
    return `${hero(parts)}
      ${semesterCard(parts, calc, state)}
      ${aimCard(parts, calc)}
      ${pastCard(parts, calc, result, state)}
      <p class="attendance-foot">SGPA is each subject's grade points times its credits, added up, over the credits. CU's letters: A+ 10, A 9, B+ 8, B 7, C+ 6, C 5, D 4, F 0. A course marked Qualified carries no grade point. CU grades relatively, so a grade here is a guess until results are out. What you type stays in this browser.</p>`;
  }

  // After a keystroke: swap only the figures, so the field being typed in
  // keeps its caret. False when the markup changed shape and needs a redraw.
  function patchGpa(view, html) {
    // Parsed inertly, as its own document; nodes move over on replaceWith.
    const fresh = new view.ownerDocument.defaultView.DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
    const outputs = [...fresh.body.querySelectorAll("[data-gpa-out]")];
    const live = [...view.querySelectorAll("[data-gpa-out]")];
    if (outputs.length !== live.length || outputs.some((node, index) => node.dataset.gpaOut !== live[index].dataset.gpaOut)) return false;
    outputs.forEach((node, index) => {
      const current = live[index];
      if (node.dataset.gpaOut === "hero") {
        const freshHero = node.closest(".fc-hero");
        const liveHero = current.closest(".fc-hero");
        if (freshHero && liveHero) {
          if (liveHero.className !== freshHero.className) liveHero.className = freshHero.className;
          const aria = freshHero.getAttribute("aria-label") || "";
          if (liveHero.getAttribute("aria-label") !== aria) liveHero.setAttribute("aria-label", aria);
        }
      }
      if (node.outerHTML !== current.outerHTML) current.replaceWith(node);
    });
    return true;
  }

  api.renderGpa = renderGpa;
  api.gpaRows = gpaRows;
  api.gpaParts = gpaParts;
  api.patchGpa = patchGpa;
  api.marksPartSwitch = marksPartSwitch;
  api.gpaTeaser = gpaTeaser;
})(globalThis);
