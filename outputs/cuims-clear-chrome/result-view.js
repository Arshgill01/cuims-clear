// Result tab inside Marks: polite result watch & CUIMS traffic shield,
// calm "Unseal your result" reveal, "Your call vs. CUIMS" prediction diff,
// "Internals -> final grade" relative-grading decoder, and a privacy-safe
// 1080x1920 Result Slip PNG rendered completely offline. Every HTML string
// is escaped; UID and student name are never read or drawn.

(function (root) {
  const api = root.CuimsResultView || (root.CuimsResultView = {});
  const A = () => root.CuimsAttendance || {};
  const M = () => root.CuimsMarks || {};
  const esc = (value) => A().escapeHtml(value);

  const RESULT_URL = "https://students.cuchd.in/result.aspx";
  const TRAFFIC_CODES = new Set(["portal-busy", "page-limit", "backoff", "busy", "cooldown", "server", "network"]);
  const SLIP_MODES = [
    ["full", "Full slip"],
    ["summary", "Summary only"],
    ["cleared", "All cleared"],
  ];
  const SLIP_W = 1080;
  const SLIP_H = 1920;

  const gpa = (value) => (value == null || !Number.isFinite(value) ? "—" : (Math.round(value * 100) / 100).toFixed(2));
  const deltaText = (value) => (value == null || !Number.isFinite(value) ? "" : `${value >= 0 ? "+" : "−"}${Math.abs(Math.round(value * 100) / 100).toFixed(2)}`);
  const plural = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;
  const codeKey = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const semLabel = (sem) => (sem != null && sem !== "" ? `Semester ${sem}` : "Latest semester");
  const semTag = (sem) => (sem != null && sem !== "" ? `Sem ${sem}` : "Latest sem");
  const semShort = (sem) => (sem != null && sem !== "" ? `S${sem}` : "S?");
  const slipFilename = (latest) => (latest?.sem != null && latest.sem !== "" ? `cuims-clear-result-sem${latest.sem}.png` : "cuims-clear-result.png");

  function gradeLabel(grade) {
    const raw = String(grade ?? "").trim();
    if (!raw || /^(?:-|-{2,3}|n\/?a)$/i.test(raw)) return "Pending";
    return raw;
  }

  function courseRevealKey(course, index) {
    const code = codeKey(course?.code);
    if (code) return code;
    const title = String(course?.title || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return title ? `title:${title}` : `idx:${index}`;
  }

  function isCourseRevealed(revealed, course, index) {
    if (!revealed) return false;
    const set = revealed instanceof Set ? revealed : new Set(revealed);
    if (set.has(index)) return true;
    return set.has(courseRevealKey(course, index));
  }

  function normalizeReveal(stored) {
    const raw = stored && typeof stored === "object" ? stored : {};
    const seen = new Set();
    const revealed = [];
    if (Array.isArray(raw.revealed)) {
      for (const entry of raw.revealed) {
        if (typeof entry === "number" && Number.isInteger(entry) && entry >= 0) {
          if (!seen.has(entry)) { seen.add(entry); revealed.push(entry); }
        } else if (typeof entry === "string") {
          const trimmed = entry.trim();
          if (!trimmed) continue;
          const value = /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
          if (!seen.has(value)) { seen.add(value); revealed.push(value); }
        }
      }
    }
    return {
      seenSem: Number.isFinite(Number(raw.seenSem)) ? Number(raw.seenSem) : 0,
      unsealingSem: Number.isFinite(Number(raw.unsealingSem)) ? Number(raw.unsealingSem) : 0,
      revealed,
      slipMode: ["full", "summary", "cleared"].includes(raw.slipMode) ? raw.slipMode : "full",
      archivedPredictions: raw.archivedPredictions && typeof raw.archivedPredictions === "object" ? raw.archivedPredictions : {},
    };
  }

  // True when a newer graded semester has arrived that the student has not
  // yet finished unsealing.
  function hasUnsealed(result, reveal) {
    const latest = M().latestSemester?.(result);
    if (!latest || !(latest.sem > 0)) return false;
    const state = normalizeReveal(reveal);
    return latest.sem > state.seenSem;
  }

  // ---- banners & polite result watch ----

  // Compact non-spoiler notice shown on Internals / GPA when a fresh result
  // is waiting behind the seal.
  function renderSealedNotice(result, reveal) {
    if (!hasUnsealed(result, reveal)) return "";
    const latest = M().latestSemester(result);
    const headline = latest.partial ? `${semLabel(latest.sem)} grades are posting` : `${semLabel(latest.sem)} result is out`;
    return `<button type="button" class="rs-notice" data-marks-part="result">
      <span class="rs-notice-dot" aria-hidden="true"></span>
      <span><strong>${esc(headline)}</strong></span>
      <span class="rs-notice-go">Unseal <span aria-hidden="true">→</span></span>
    </button>`;
  }

  function trafficShield(state, now) {
    const remaining = Math.ceil((Number(state.nextRefreshAt || 0) - now.getTime()) / 60000);
    const wait = remaining > 0 ? ` Next check in about ${remaining} min.` : " You can check again now.";
    return `<section class="rs-shield" role="status" aria-label="CUIMS traffic shield">
      <p class="rs-shield-head">CUIMS is busy right now</p>
      <p class="rs-shield-copy">Result days bring heavy traffic. CUIMS Clear paused briefly so your session is not locked out.${esc(wait)} Your last read stays safe below.</p>
      <p class="rs-shield-actions">
        <button type="button" class="text-button" data-goto="club" data-play="1">Play Proxy Run while you wait</button>
        <a class="text-button" href="${RESULT_URL}" target="_blank" rel="noreferrer">Open Result on CUIMS<span aria-hidden="true"> ↗</span></a>
      </p>
    </section>`;
  }

  function renderWatch(result, state = {}) {
    const now = state.now || new Date();
    const latest = M().latestSemester?.(result);
    const sealed = hasUnsealed(result, state.reveal);
    const note = state.working
      ? state.phase || "Checking Result…"
      : result?.savedAt
        ? `Checked ${A().ago(result.savedAt, now)}${latest && !sealed ? ` · ${semTag(latest.sem)}` : ""}`
        : "Not checked yet";
    const button = state.hasLogin === false
      ? ""
      : A().refreshButton(
          { ...state, due: Boolean(result?.savedAt) && now.getTime() - result.savedAt > 12 * 60 * 60 * 1000 },
          "refresh-button",
          result?.savedAt ? "Check again" : "Check result",
          "data-result-refresh",
        );
    const feedback = state.error && TRAFFIC_CODES.has(state.code)
      ? trafficShield(state, now)
      : state.error
        ? A().refreshMessage(state)
        : state.resultWaiting && !state.working
          ? `<p class="attendance-info" role="status">Result loads calmly a minute after your last CUIMS page. Opening Result on CUIMS also hands it over at once.</p>`
          : "";
    return `<div class="attendance-bar">
      <p class="attendance-note" role="status" aria-live="polite">${esc(note)}</p>
      ${button}
    </div>
    ${feedback}`;
  }

  // ---- calm unseal flow ----

  function sealedEnvelope(latest) {
    const label = semLabel(latest.sem);
    const posted = latest.courses.length - (latest.pendingCount || 0);
    const eyebrow = latest.provisional ? "Grades posted · SGPA estimated" : "Official result ready";
    const title = latest.partial ? `${label} grades are posting` : `${label} result is out`;
    const copy = latest.partial
      ? `${posted} of ${latest.courses.length} subjects graded so far. Unseal each course at your own pace, or open the whole sheet at once.`
      : `${plural(latest.courses.length, "subject")} on your sheet. Unseal each course at your own pace, or open the whole sheet at once.`;
    return `<section class="rs-envelope" aria-label="${esc(label)} result sealed">
      <div class="rs-seal" aria-hidden="true"><span>//</span></div>
      <p class="rs-eyebrow">${esc(eyebrow)}</p>
      <h2 class="rs-env-title">${esc(title)}</h2>
      <p class="rs-env-copy">${esc(copy)}</p>
      <div class="rs-env-actions">
        <button type="button" class="save-button" data-result-unseal="step">Unseal one by one</button>
        <button type="button" class="clear-button" data-result-unseal="all">Show all at once</button>
      </div>
    </section>`;
  }

  function unsealingView(latest, reveal) {
    const shown = new Set(reveal.revealed);
    const openedCourses = latest.courses.filter((course, index) => isCourseRevealed(shown, course, index));
    const openedCredits = M().gradedCredits(openedCourses);
    const openedPoints = openedCourses.reduce((sum, course) => {
      const pts = M().gradePoints(course.grade);
      return pts == null || !(course.credits > 0) ? sum : sum + pts * course.credits;
    }, 0);
    const runningSgpa = openedCredits > 0 ? openedPoints / openedCredits : null;
    const priorCredits = latest.totalCredits - latest.credits;
    const priorPoints = latest.cgpaBefore != null ? latest.cgpaBefore * priorCredits : 0;
    const runningCgpa = openedCredits > 0 && priorCredits > 0 ? (priorPoints + openedPoints) / (priorCredits + openedCredits) : null;
    const rows = latest.courses
      .map((course, index) => {
        const isOpen = isCourseRevealed(shown, course, index);
        const band = M().gradeBand(course.grade);
        const cr = course.credits > 0 ? ` · ${esc(M().round2(course.credits))} cr` : "";
        if (isOpen) {
          return `<li class="rs-flip is-open">
            <div class="rs-course-info">
              <strong class="rs-course-title">${esc(course.title)}</strong>
              <span class="rs-course-meta">${esc(course.code)}${cr}</span>
            </div>
            <span class="rs-grade is-${esc(band)}">${esc(gradeLabel(course.grade))}</span>
          </li>`;
        }
        return `<li>
          <button type="button" class="rs-flip is-sealed" data-result-flip="${index}" aria-label="Reveal grade for ${esc(course.title)}">
            <span class="rs-course-info">
              <strong class="rs-course-title">${esc(course.title)}</strong>
              <span class="rs-course-meta">${esc(course.code)}${cr}</span>
            </span>
            <span class="rs-tap">Tap to reveal</span>
          </button>
        </li>`;
      })
      .join("");
    const label = semLabel(latest.sem);
    return `<section class="fc-hero rs-hero is-${runningSgpa == null ? "none" : runningSgpa >= 7 ? "good" : runningSgpa >= 5 ? "risk" : "low"}" aria-label="Unsealing ${esc(label)}">
      <div class="fc-hero-top">
        <div class="fc-hero-figure">
          <p class="fc-eyebrow">${esc(label)} · ${openedCourses.length} of ${latest.courses.length} revealed</p>
          <p class="fc-big">${esc(gpa(runningSgpa))}</p>
          <p class="fc-range">${openedCredits > 0 ? `running SGPA over ${esc(M().round2(openedCredits))} credits` : "Tap any subject below to reveal its grade"}</p>
        </div>
        ${runningCgpa != null ? `<div class="fc-verdict gpa-verdict">
          <span class="gpa-verdict-label">Running CGPA</span>
          <strong>${esc(gpa(runningCgpa))}</strong>
          <span>${esc(deltaText(runningCgpa - latest.cgpaBefore))} from ${esc(gpa(latest.cgpaBefore))}</span>
        </div>` : ""}
      </div>
    </section>
    <section class="leave rs-card" aria-label="Unseal courses">
      <div class="section-head">
        <span class="section-label">Tap each subject</span>
        <button type="button" class="text-button" data-result-unseal="all">Reveal all</button>
      </div>
      <ul class="rs-flip-list">${rows}</ul>
    </section>`;
  }

  // ---- revealed cards ----

  function resultHero(latest) {
    const label = semLabel(latest.sem);
    const posted = latest.courses.length - (latest.pendingCount || 0);
    const tone = latest.failed > 0 ? "low" : latest.sgpa == null ? "none" : latest.sgpa >= 7 ? "good" : latest.sgpa >= 5 ? "risk" : "low";
    const change = deltaText(latest.cgpaDelta);
    const eyebrow = latest.partial
      ? `${label} · ${posted} of ${latest.courses.length} graded`
      : latest.provisional
        ? `${label} · provisional`
        : `${label} · official`;
    const statusParts = [];
    if (latest.credits > 0) statusParts.push(`${M().round2(latest.credits)} credits`);
    if (latest.sgpaProvisional) statusParts.push("SGPA estimated");
    if (latest.failed > 0) statusParts.push(`${plural(latest.failed, "subject")} to reappear`);
    if (latest.partial) statusParts.push(`${latest.pendingCount} pending`);
    else if (latest.allPassed) statusParts.push("all cleared");
    const status = statusParts.join(" · ");
    const bars = latest.semesters.length > 1
      ? `<ol class="mk-sems rs-sems" aria-label="SGPA by semester">${latest.semesters
          .map((sem) => `<li${sem.sem === latest.sem ? ' class="is-latest"' : ""}><span class="mk-sem-bar" style="height:${Math.max(8, Math.min(100, (sem.sgpa ?? 0) * 10)).toFixed(0)}%"></span><b>${esc(gpa(sem.sgpa))}</b><span>${esc(semShort(sem.sem))}</span></li>`)
          .join("")}</ol>`
      : "";
    return `<section class="fc-hero rs-hero is-${tone}" aria-label="${esc(label)} SGPA ${esc(gpa(latest.sgpa))}, CGPA ${esc(gpa(latest.cgpa))}">
      <div class="fc-hero-top">
        <div class="fc-hero-figure">
          <p class="fc-eyebrow">${esc(eyebrow)}</p>
          <p class="fc-big">${esc(gpa(latest.sgpa))}</p>
          <p class="fc-range">${esc(status)}</p>
        </div>
        <div class="fc-verdict gpa-verdict">
          <span class="gpa-verdict-label">${latest.cgpaProvisional ? "Provisional CGPA" : "CGPA"}</span>
          <strong>${esc(gpa(latest.cgpa))}</strong>
          <span>${esc(change ? `${change} from ${gpa(latest.cgpaBefore)}` : `${M().round2(latest.totalCredits)} credits`)}</span>
        </div>
      </div>
      ${bars}
    </section>`;
  }

  function coursesCard(latest) {
    const label = semLabel(latest.sem);
    const rows = latest.courses
      .map((course) => {
        const band = M().gradeBand(course.grade);
        const cr = course.credits > 0 ? ` · ${esc(M().round2(course.credits))} cr` : "";
        return `<li class="rs-course-row">
          <div class="rs-course-info">
            <strong class="rs-course-title">${esc(course.title)}</strong>
            <span class="rs-course-meta">${esc(course.code)}${cr}</span>
          </div>
          <span class="rs-grade is-${esc(band)}">${esc(gradeLabel(course.grade))}</span>
        </li>`;
      })
      .join("");
    return `<section class="leave rs-card" aria-label="${esc(label)} grades">
      <div class="section-head">
        <span class="section-label">${esc(label)} grades</span>
        <span class="section-meta">${esc(plural(latest.courses.length, "subject"))}</span>
      </div>
      <ul class="rs-course-list">${rows}</ul>
    </section>`;
  }

  function predictionCard(diff, hasActiveCalc, latest) {
    if (!diff) return "";
    const delta = diff.sgpaDelta;
    const tone = delta == null ? "quiet" : Math.abs(delta) < 0.005 ? "good" : delta > 0 ? "good" : "warn";
    const headline = delta == null
      ? `${diff.exact} of ${diff.matched} exact`
      : Math.abs(delta) < 0.005
        ? "Spot on"
        : delta > 0
          ? `${deltaText(delta)} above your call`
          : `${deltaText(delta)} below your call`;
    const parts = [];
    if (diff.exact) parts.push(`${diff.exact} exact`);
    if (diff.higher) parts.push(`${diff.higher} higher`);
    if (diff.lower) parts.push(`${diff.lower} lower`);
    const rows = diff.rows
      .map((row) => {
        const move = row.diff === 0 ? "is-exact" : row.diff > 0 ? "is-up" : "is-down";
        const tag = row.diff === 0 ? "=" : row.diff > 0 ? `+${row.diff}` : `−${Math.abs(row.diff)}`;
        return `<li class="rs-diff-row">
          <span class="rs-diff-title">${esc(row.title)}</span>
          <span class="rs-diff-pair"><span>${esc(row.predicted)}</span><span aria-hidden="true">→</span><strong>${esc(row.actual)}</strong></span>
          <span class="rs-diff-tag ${move}">${esc(tag)}</span>
        </li>`;
      })
      .join("");
    const surprise = diff.bestSurprise
      ? `<p class="rs-diff-note">Biggest lift: <strong>${esc(diff.bestSurprise.title)}</strong> (${esc(diff.bestSurprise.predicted)} → ${esc(diff.bestSurprise.actual)}).</p>`
      : "";
    const actualLabel = latest?.sgpaProvisional ? "Estimated" : "Official";
    return `<section class="leave rs-card rs-diff" aria-label="Your call versus CUIMS">
      <div class="section-head">
        <span class="section-label">Your call vs. CUIMS</span>
        <span class="rs-pill is-${tone}">${esc(headline)}</span>
      </div>
      ${diff.predictedSgpa != null ? `<div class="rs-diff-nums">
        <div><span>Predicted</span><strong>${esc(gpa(diff.predictedSgpa))}</strong></div>
        <span class="rs-diff-arrow" aria-hidden="true">→</span>
        <div><span>${actualLabel}</span><strong>${esc(gpa(diff.actualSgpa))}</strong></div>
      </div>` : ""}
      ${parts.length ? `<p class="rs-diff-summary">${esc(parts.join(" · "))}</p>` : ""}
      ${surprise}
      <ul class="rs-diff-list">${rows}</ul>
      ${hasActiveCalc ? `<button type="button" class="text-button" data-result-next-sem>Start fresh for next semester</button>` : ""}
    </section>`;
  }

  function decoderCard(rows) {
    if (!rows?.length) return "";
    const items = rows
      .map((row) => `<li class="rs-dec-row">
        <div class="rs-course-info">
          <strong class="rs-course-title">${esc(row.title)}</strong>
          <span class="rs-course-meta">${esc(M().round2(row.points))}/${esc(M().round2(row.outOf))} internal · ${esc(M().formatPercent(row.percent))}%</span>
        </div>
        <span class="rs-grade is-${esc(row.band)}">${esc(row.grade)}</span>
      </li>`)
      .join("");
    return `<details class="leave rs-card rs-decoder" data-keep="rs-decoder">
      <summary><span class="section-label">Internals → final grade</span><span class="section-meta">${esc(plural(rows.length, "subject"))}</span></summary>
      <ul class="rs-dec-list">${items}</ul>
      <p class="rs-note">CU grades relatively against each course's batch, so similar internal percentages can land different final letters.</p>
    </details>`;
  }

  function slipCard(latest, mode) {
    const active = ["full", "summary", "cleared"].includes(mode) ? mode : "full";
    const toggles = SLIP_MODES.map(([id, text]) => {
      const label = id === "cleared" && !latest.allPassed ? "Status only" : text;
      return `<button type="button" role="radio" data-slip-mode="${id}" aria-checked="${id === active}">${esc(label)}</button>`;
    }).join("");
    const tag = semTag(latest.sem);
    const label = semLabel(latest.sem);
    const prov = latest.provisional ? " · provisional" : "";
    const preview = active === "full"
      ? `${tag} · ${gpa(latest.sgpa)} SGPA · ${gpa(latest.cgpa)} CGPA · ${plural(latest.courses.length, "grade")}${prov}`
      : active === "summary"
        ? `${tag} · ${gpa(latest.sgpa)} SGPA · ${gpa(latest.cgpa)} CGPA · subjects hidden${prov}`
        : latest.allPassed
          ? `${label} · All cleared · no grades or numbers shown`
          : latest.partial
            ? `${label} · Grades posting · no grades or numbers shown`
            : `${label} complete · no grades or numbers shown`;
    return `<section class="leave rs-card rs-slip" aria-label="Shareable result slip">
      <div class="section-head">
        <span class="section-label">Shareable result slip</span>
        <span class="section-meta">No UID or name</span>
      </div>
      <div class="goal rs-slip-modes" role="radiogroup" aria-label="Result slip privacy">${toggles}</div>
      <p class="rs-slip-preview">${esc(preview)}</p>
      <div class="rs-slip-actions">
        <button type="button" class="save-button" data-slip-action="save">Save image</button>
        <button type="button" class="clear-button" data-slip-action="copy">Copy image</button>
      </div>
    </section>`;
  }

  function earlierSemestersCard(result, latestSem) {
    const earlier = (result?.semesters || [])
      .filter((sem) => (sem.sem != null && latestSem != null ? sem.sem < latestSem : sem.sem !== latestSem) && (sem.courses?.length || 0) > 0)
      .sort((a, b) => (b.sem ?? 0) - (a.sem ?? 0));
    if (!earlier.length) return "";
    const blocks = earlier
      .map((sem) => {
        const gradedCr = M().gradedCredits?.(sem.courses) || 0;
        const pts = (sem.courses || []).reduce((sum, c) => {
          const p = M().gradePoints?.(c.grade);
          return p != null && c.credits > 0 ? sum + p * c.credits : sum;
        }, 0);
        const validSgpa = M().validOfficialGpa ? M().validOfficialGpa(sem.sgpa, pts, gradedCr) : sem.sgpa;
        const semSgpa = validSgpa ?? (gradedCr > 0 ? pts / gradedCr : null);
        const list = sem.courses
          .map((course) => `<li class="rs-course-row">
            <div class="rs-course-info">
              <strong class="rs-course-title">${esc(course.title)}</strong>
              <span class="rs-course-meta">${esc(course.code)}${course.credits > 0 ? ` · ${esc(M().round2(course.credits))} cr` : ""}</span>
            </div>
            <span class="rs-grade is-${esc(M().gradeBand(course.grade))}">${esc(gradeLabel(course.grade))}</span>
          </li>`)
          .join("");
        return `<div class="rs-old-sem">
          <div class="rs-old-head"><strong>${esc(semLabel(sem.sem))}</strong><span>SGPA ${esc(gpa(semSgpa))}</span></div>
          <ul class="rs-course-list">${list}</ul>
        </div>`;
      })
      .join("");
    return `<details class="leave rs-card rs-past" data-keep="rs-past">
      <summary><span class="section-label">Earlier semesters</span><span class="section-meta">${esc(plural(earlier.length, "semester"))}</span></summary>
      ${blocks}
    </details>`;
  }

  // Whole Result tab content.
  function renderResult(result, state = {}) {
    const watch = renderWatch(result, state);
    const latest = M().latestSemester?.(result);
    if (!latest) {
      return `${watch}
      <div class="attendance-empty rs-empty">
        <p>${result?.savedAt ? "CUIMS has no graded semester on Result yet." : "Reads your official grades, SGPA and CGPA from CUIMS's Result page — one paced check at a time, never flooding the portal."}</p>
        ${state.hasLogin === false
          ? `<button type="button" class="save-button" data-goto="login">Open Login</button>`
          : `<p class="rs-empty-link"><a class="text-button" href="${RESULT_URL}" target="_blank" rel="noreferrer">Open Result on CUIMS<span aria-hidden="true"> ↗</span></a></p>`}
      </div>`;
    }
    const reveal = normalizeReveal(state.reveal);
    if (latest.sem > reveal.seenSem) {
      if (reveal.unsealingSem === latest.sem) return `${watch}${unsealingView(latest, reveal)}`;
      return `${watch}${sealedEnvelope(latest)}`;
    }
    const activeDiff = state.calc?.rows?.length ? M().comparePrediction(state.calc, latest) : null;
    const archived = latest.sem != null ? reveal.archivedPredictions[latest.sem] : null;
    const diff = activeDiff || (archived ? M().comparePrediction(archived, latest) : null);
    const activeCalcMatches = Boolean(activeDiff);
    const decoded = M().internalsDecoder(state.marksSaved, latest, {
      includeSkills: state.includeSkills !== false,
      plans: state.plans || null,
    });
    return `${watch}
      ${resultHero(latest)}
      ${predictionCard(diff, activeCalcMatches, latest)}
      ${coursesCard(latest)}
      ${decoderCard(decoded)}
      ${slipCard(latest, reveal.slipMode)}
      ${earlierSemestersCard(result, latest.sem)}
      <p class="attendance-foot">Read from CUIMS's Result page. UID, student name and photo are never kept or placed on saved images.</p>`;
  }

  // ---- privacy-safe 1080x1920 Result Slip ----

  // Pure data model for the slip, verified directly in tests to prove privacy
  // modes never leak UID, name, or hidden grades/figures.
  function slipPayload(latest, mode = "full") {
    if (!latest) return null;
    const kind = ["full", "summary", "cleared"].includes(mode) ? mode : "full";
    const hasSem = latest.sem != null && latest.sem !== "";
    const base = {
      mode: kind,
      kicker: latest.provisional ? "PROVISIONAL RESULT SLIP" : "OFFICIAL RESULT SLIP",
      semester: hasSem ? `SEMESTER ${latest.sem}` : "LATEST SEMESTER",
      allPassed: latest.allPassed,
      provisional: Boolean(latest.provisional),
      credits: `${M().round2(latest.credits)} CREDITS`,
    };
    if (kind === "cleared") {
      const posted = latest.courses.length - (latest.pendingCount || 0);
      return {
        ...base,
        headline: latest.allPassed
          ? "ALL CLEARED"
          : latest.partial
            ? "GRADES POSTING"
            : hasSem
              ? `SEMESTER ${latest.sem} COMPLETE`
              : "RESULT RECORDED",
        subtitle: latest.allPassed
          ? hasSem
            ? `Every course in Semester ${latest.sem} passed.`
            : "Every course passed."
          : latest.partial
            ? `${posted} of ${latest.courses.length} courses graded so far.`
            : hasSem
              ? `Semester ${latest.sem} result recorded.`
              : "Result recorded.",
        sgpa: null,
        cgpa: null,
        cgpaDelta: null,
        courses: [],
      };
    }
    const summary = {
      ...base,
      headline: gpa(latest.sgpa),
      subtitle: latest.sgpaProvisional ? "ESTIMATED SEMESTER GPA" : "SEMESTER GPA",
      cgpaLabel: latest.cgpaProvisional ? "ESTIMATED CUMULATIVE GPA" : "CUMULATIVE GPA",
      sgpa: gpa(latest.sgpa),
      cgpa: gpa(latest.cgpa),
      cgpaDelta: latest.cgpaDelta != null ? deltaText(latest.cgpaDelta) : null,
      courses: [],
    };
    if (kind === "summary") return summary;
    return {
      ...summary,
      courses: latest.courses.map((course) => ({
        title: course.title,
        credits: course.credits > 0 ? `${M().round2(course.credits)} CR` : "—",
        grade: gradeLabel(course.grade),
        band: M().gradeBand(course.grade),
      })),
    };
  }

  function themeColours() {
    const el = root.document?.documentElement;
    const css = el ? root.getComputedStyle(el) : null;
    const pick = (name, fallback) => css?.getPropertyValue(name)?.trim() || fallback;
    return {
      signature: el?.dataset?.signature || "",
      brand: pick("--brand-bg", "#181a17"),
      paper: pick("--hero-ink", "#ededec"),
      muted: pick("--hero-muted", "#b0b1b0"),
      line: pick("--hero-line", "#363835"),
      accent: pick("--brand-ink", "#b7f34a"),
      surface: pick("--surface", "#ffffff"),
      canvas: pick("--canvas", "#f2f3ee"),
      ink: pick("--ink", "#181a17"),
      good: pick("--hero-good", "#b7f34a"),
      warn: pick("--hero-warn", "#d49e2a"),
      bad: pick("--hero-bad", "#cd634f"),
    };
  }

  function fitText(ctx, text, maxWidth) {
    let value = String(text || "");
    if (ctx.measureText(value).width <= maxWidth) return value;
    while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) value = value.slice(0, -1);
    return `${value}…`;
  }

  function drawResultSlip(latest, { mode = "full", colours = themeColours() } = {}) {
    const payload = slipPayload(latest, mode);
    if (!payload) return null;
    const canvas = root.document.createElement("canvas");
    canvas.width = SLIP_W;
    canvas.height = SLIP_H;
    const ctx = canvas.getContext("2d");
    const SANS = '"Avenir Next", Avenir, "Segoe UI Variable Display", "Segoe UI", "Helvetica Neue", sans-serif';
    const MONO = 'ui-monospace, Menlo, Consolas, "Courier New", monospace';
    const isAlpine = colours.signature === "alpine";
    const isNutcracker = colours.signature === "nutcracker";

    const bg = isAlpine ? "#f5f1e8" : colours.brand;
    const fg = isAlpine ? "#182436" : colours.paper;
    const muted = isAlpine ? "#5b6575" : colours.muted;
    const accent = isAlpine ? "#c81d25" : isNutcracker ? "#e8c26a" : colours.accent;
    const bad = isAlpine ? "#b8292f" : colours.bad;
    const rule = isAlpine ? "rgba(24,36,54,0.16)" : colours.line;

    // Background + subtle monogram watermark.
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, SLIP_W, SLIP_H);

    // Signature framing details (tasteful, crisp).
    if (isAlpine) {
      ctx.fillStyle = "#c81d25";
      ctx.fillRect(0, 0, SLIP_W, 18);
      ctx.fillStyle = "#193829";
      ctx.fillRect(0, 18, SLIP_W, 8);
      ctx.strokeStyle = rule;
      ctx.lineWidth = 3;
      ctx.strokeRect(48, 56, SLIP_W - 96, SLIP_H - 112);
    } else if (isNutcracker) {
      ctx.strokeStyle = "rgba(232,194,106,0.45)";
      ctx.lineWidth = 3;
      ctx.strokeRect(44, 44, SLIP_W - 88, SLIP_H - 88);
      ctx.strokeStyle = "rgba(232,194,106,0.18)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(58, 58, SLIP_W - 116, SLIP_H - 116);
    }

    ctx.save();
    ctx.fillStyle = rule;
    ctx.globalAlpha = 0.35;
    ctx.font = `800 960px ${MONO}`;
    ctx.textAlign = "right";
    ctx.fillText("//", SLIP_W + 90, SLIP_H + 80);
    ctx.restore();

    // Header.
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = accent;
    ctx.font = `800 32px ${MONO}`;
    ctx.fillText("//  CUIMS CLEAR", 96, 152);
    ctx.textAlign = "right";
    ctx.fillStyle = muted;
    ctx.font = `700 28px ${SANS}`;
    ctx.fillText(payload.kicker, SLIP_W - 96, 152);

    ctx.fillStyle = rule;
    ctx.fillRect(96, 188, SLIP_W - 192, 2);

    // Semester eyebrow.
    ctx.textAlign = "left";
    ctx.fillStyle = muted;
    ctx.font = `800 34px ${SANS}`;
    ctx.fillText(`${payload.semester}  ·  ${payload.credits}`, 96, 290);

    if (payload.mode === "cleared") {
      ctx.fillStyle = accent;
      let headSize = 128;
      ctx.font = `800 ${headSize}px ${SANS}`;
      while (headSize > 64 && ctx.measureText(payload.headline).width > SLIP_W - 192) {
        headSize -= 8;
        ctx.font = `800 ${headSize}px ${SANS}`;
      }
      ctx.fillText(fitText(ctx, payload.headline, SLIP_W - 192), 92, 760);
      ctx.fillStyle = fg;
      ctx.font = `600 48px ${SANS}`;
      ctx.fillText(fitText(ctx, payload.subtitle, SLIP_W - 192), 96, 860);
      ctx.fillStyle = rule;
      ctx.fillRect(96, 940, 220, 6);
      ctx.fillStyle = muted;
      ctx.font = `600 34px ${SANS}`;
      ctx.fillText("CHANDIGARH UNIVERSITY", 96, 1020);
    } else {
      // Big SGPA hero.
      ctx.fillStyle = fg;
      ctx.font = `800 248px ${SANS}`;
      ctx.fillText(payload.sgpa, 86, 560);
      ctx.fillStyle = accent;
      ctx.font = `800 34px ${SANS}`;
      ctx.fillText(payload.subtitle, 96, 622);

      // CGPA strip beside/below.
      ctx.fillStyle = rule;
      ctx.fillRect(96, 678, SLIP_W - 192, 2);
      ctx.fillStyle = muted;
      ctx.font = `700 30px ${SANS}`;
      ctx.fillText(payload.cgpaLabel || "CUMULATIVE GPA", 96, 748);
      ctx.fillStyle = fg;
      ctx.font = `800 92px ${SANS}`;
      ctx.fillText(payload.cgpa, 96, 846);
      if (payload.cgpaDelta) {
        const cw = ctx.measureText(payload.cgpa).width;
        ctx.fillStyle = accent;
        ctx.font = `700 42px ${SANS}`;
        ctx.fillText(payload.cgpaDelta, 96 + cw + 28, 840);
      }

      if (payload.courses.length) {
        ctx.fillStyle = rule;
        ctx.fillRect(96, 904, SLIP_W - 192, 2);
        const list = payload.courses.length > 10 ? payload.courses.slice(0, 9) : payload.courses;
        const rowH = list.length >= 10 ? 72 : list.length > 7 ? 74 : 88;
        let y = 986;
        for (const course of list) {
          const longGrade = course.grade.length > 2;
          ctx.font = longGrade ? `700 28px ${SANS}` : `800 38px ${MONO}`;
          const gradeW = Math.max(76, ctx.measureText(course.grade).width);
          const creditRight = SLIP_W - 96 - gradeW - 28;
          ctx.textAlign = "right";
          ctx.fillStyle = course.band === "good" ? accent : course.band === "bad" ? bad : fg;
          ctx.fillText(course.grade, SLIP_W - 96, y);
          ctx.fillStyle = muted;
          ctx.font = `600 26px ${MONO}`;
          ctx.fillText(course.credits, creditRight, y - 2);
          const creditW = ctx.measureText(course.credits).width;
          ctx.textAlign = "left";
          ctx.fillStyle = fg;
          ctx.font = `650 34px ${SANS}`;
          ctx.fillText(fitText(ctx, course.title, Math.max(240, creditRight - creditW - 124)), 96, y);
          y += rowH;
        }
        if (payload.courses.length > list.length) {
          const extra = payload.courses.length - list.length;
          ctx.textAlign = "left";
          ctx.fillStyle = muted;
          ctx.font = `600 28px ${SANS}`;
          ctx.fillText(`+${extra} more ${extra === 1 ? "course" : "courses"}`, 96, y + 8);
        }
      } else {
        ctx.fillStyle = muted;
        ctx.font = `600 38px ${SANS}`;
        ctx.fillText(payload.allPassed ? "All courses cleared." : "Result recorded.", 96, 980);
      }
    }

    // Footer privacy stamp.
    ctx.fillStyle = rule;
    ctx.fillRect(96, SLIP_H - 180, SLIP_W - 192, 2);
    ctx.textAlign = "left";
    ctx.fillStyle = muted;
    ctx.font = `600 28px ${SANS}`;
    ctx.fillText("Generated locally · UID & name omitted", 96, SLIP_H - 116);
    ctx.textAlign = "right";
    ctx.fillStyle = accent;
    ctx.font = `800 28px ${MONO}`;
    ctx.fillText("cuims-clear", SLIP_W - 96, SLIP_H - 116);

    return canvas;
  }

  api.normalizeReveal = normalizeReveal;
  api.courseRevealKey = courseRevealKey;
  api.isCourseRevealed = isCourseRevealed;
  api.slipFilename = slipFilename;
  api.hasUnsealed = hasUnsealed;
  api.renderSealedNotice = renderSealedNotice;
  api.renderWatch = renderWatch;
  api.renderResult = renderResult;
  api.slipPayload = slipPayload;
  api.drawResultSlip = drawResultSlip;
  api.SLIP_W = SLIP_W;
  api.SLIP_H = SLIP_H;
})(globalThis);
