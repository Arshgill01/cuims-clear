// Two readings of data the extension already keeps, with no request of their
// own. No DOM, so the popup and tests share them.
//
// - What changed since the student last looked: new classes and how they
//   went, leave decided, marks posted. The popup keeps a small baseline
//   (attendance counts per subject, each application's state, each posted
//   assessment) and compares the latest reads with it.
// - Absences worth checking: marks in the class record the Forecast keeps
//   that disagree with something else CUIMS has said. An absence on a day
//   whose leave is approved, a class marked twice at the same time, an
//   absence on a holiday or a break in CU's calendar. Teachers fix these on
//   request; nobody finds them by scrolling CUIMS.

(function (root) {
  const api = root.CuimsInsights || (root.CuimsInsights = {});
  const A = () => root.CuimsAttendance || {};
  const norm = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const BASELINE_VERSION = 1;

  // ---- since you last looked ----

  function leaveApps(leaves) {
    return [...(leaves?.apps?.dl || []), ...(leaves?.apps?.ml || [])].filter((app) => app && app.id);
  }

  function markKey(item) {
    return `${String(item.name || "").trim()}|${Number(item.max)}`;
  }

  // The marks of the session CUIMS calls current.
  function currentMarks(saved) {
    const sessions = saved?.sessions || {};
    return sessions[saved?.current] || Object.values(sessions).sort((left, right) => Number(right.savedAt || 0) - Number(left.savedAt || 0))[0] || null;
  }

  const UNPUBLISHED_GRADE = /^(?:[-–—]+|N\/?A|R\.?[LA]\.?|RW|W)$|\b(?:await\w*|pending|withheld|in\s*progress|under\s*process)\b/i;

  function isPublishedGrade(grade) {
    const text = String(grade ?? "").trim();
    return Boolean(text) && !UNPUBLISHED_GRADE.test(text);
  }

  // Highest graded semester number in a saved Result (0 if none, null if unread).
  function resultSemOf(result) {
    if (!result || typeof result !== "object" || !Array.isArray(result.semesters)) return null;
    let max = 0;
    for (const semester of result.semesters) {
      const sem = Number(semester?.sem);
      if (sem > max && Array.isArray(semester.courses) && semester.courses.some((course) => isPublishedGrade(course?.grade))) max = sem;
    }
    return max;
  }

  // What the student has seen, small enough to keep: per subject attended
  // and delivered, each application's state, each posted assessment, and
  // the latest graded semester on Result.
  function capture({ snapshot, leaves, marks, result, owner = "" } = {}, now = Date.now()) {
    const subjects = {};
    for (const subject of snapshot?.subjects || []) {
      const code = norm(subject.code);
      if (code) subjects[code] = [Number(subject.attended) || 0, Number(subject.delivered) || 0];
    }
    const states = {};
    for (const app of leaveApps(leaves)) states[app.id] = app.state;
    const posted = {};
    for (const subject of currentMarks(marks)?.subjects || []) {
      const key = norm(subject.code) || String(subject.title || "");
      posted[key] = Object.fromEntries((subject.items || []).map((item) => [markKey(item), Number(item.got)]));
    }
    const resultSem = resultSemOf(result);
    return {
      v: BASELINE_VERSION,
      at: now,
      owner: String(owner || "").toUpperCase(),
      subjects,
      leaves: leaves?.apps ? states : null,
      marks: currentMarks(marks) ? posted : null,
      ...(resultSem != null ? { resultSem } : {}),
    };
  }

  // The same picture, for comparing two baselines without their clocks.
  function sameView(left, right) {
    const strip = (value) => JSON.stringify({ ...(value || {}), at: 0 });
    return strip(left) === strip(right);
  }

  const percent = (attended, delivered) => (delivered > 0 ? (attended / delivered) * 100 : null);

  // What moved between the baseline and the current reads, most telling
  // first: decided leave, posted marks, then classes. Nothing on a first
  // look, after a change of student, or across a semester (no subject in
  // common).
  function changes(base, current, { titles = {} } = {}) {
    if (!base || base.v !== BASELINE_VERSION || !current) return [];
    if (base.owner && current.owner && base.owner !== current.owner) return [];
    const items = [];
    if (base.resultSem != null && current.resultSem != null && current.resultSem > base.resultSem) {
      items.push({ type: "result", sem: current.resultSem });
    }
    const shared = Object.keys(current.subjects || {}).filter((code) => base.subjects?.[code]);
    if (Object.keys(current.subjects || {}).length && !shared.length) return items;
    const titleOf = (code) => titles[code] || code;

    if (base.leaves && current.leaves) {
      for (const [id, state] of Object.entries(current.leaves)) {
        const before = base.leaves[id];
        if (state === before || state === "pending") continue;
        if (before && before !== "pending") continue;
        items.push({ type: "leave", id, state, kind: String(id).startsWith("ml|") ? "ml" : "dl" });
      }
    }

    if (base.marks && current.marks) {
      for (const [subject, posted] of Object.entries(current.marks)) {
        const seen = base.marks[subject] || {};
        for (const [key, got] of Object.entries(posted)) {
          if (key in seen && seen[key] === got) continue;
          const [name, max] = key.split("|");
          items.push({ type: "marks", code: subject, title: titleOf(subject), name, got, max: Number(max), updated: key in seen });
        }
      }
    }

    for (const code of shared) {
      const [a0, d0] = base.subjects[code];
      const [a1, d1] = current.subjects[code];
      if (a0 === a1 && d0 === d1) continue;
      const added = Math.max(0, d1 - d0);
      const present = Math.max(0, Math.min(added, a1 - a0));
      items.push({
        type: "classes",
        code,
        title: titleOf(code),
        added,
        present,
        absent: added - present,
        excused: Math.max(0, d0 - d1),
        before: percent(a0, d0),
        after: percent(a1, d1),
      });
    }
    return items;
  }

  // ---- absences worth checking ----

  const startOf = (timing) => A().parseRange?.(timing)?.start;

  // An approved application that covers a mark: its day, and for a
  // lecture-based one, its class time.
  function coveringLeave(apps, day, start) {
    return apps.find((app) => app.state === "approved" && (app.days || []).includes(day) && (!(app.timings || []).length || app.timings.some((timing) => startOf(timing) === start)));
  }

  // `history` is attendanceHistory.subjects ({ code: { marks, at } }),
  // `leaves` attendanceLeaves, `calendar` the chosen calendar id, `exams`
  // the date sheet, `titles` code -> title. Answers one entry per mark,
  // newest first.
  function suspects({ history = {}, leaves = null, calendar = "cu", exams = [], titles = {} } = {}) {
    const apps = leaveApps(leaves);
    const out = [];
    for (const [code, entry] of Object.entries(history || {})) {
      const marks = Array.isArray(entry?.marks) ? entry.marks : [];
      const title = titles[code] || code;
      const seen = new Map();
      for (const [day, start, kind] of marks) {
        const slot = `${day}@${start}`;
        if (start >= 0) {
          seen.set(slot, (seen.get(slot) || 0) + 1);
          if (seen.get(slot) === 2) out.push({ code, title, day, start, kind, reason: "twice" });
        }
        if (kind !== "a") continue;
        const leave = coveringLeave(apps, day, start);
        // Only once the record was read after that leave was decided (falling
        // back to the leave page read time for legacy stored apps): an approval
        // moves the counts, and the record is read again then.
        const decidedAt = Number(leave?.decidedAt);
        const leaveReadAt = (Number.isFinite(decidedAt) && decidedAt > 0 ? decidedAt : Number(leave?.kind === "ml" ? leaves?.mlAt : leaves?.dlAt)) || 0;
        if (leave && Number(entry.at || 0) >= leaveReadAt) {
          out.push({ code, title, day, start, kind, reason: leave.kind === "ml" ? "ml-approved" : "dl-approved" });
          continue;
        }
        const off = A().noClassReason?.(day, { calendar, exams });
        if (off && (off.kind === "holiday" || off.kind === "break")) out.push({ code, title, day, start, kind, reason: "day-off", label: off.label });
      }
    }
    return out.sort((left, right) => (left.day < right.day ? 1 : left.day > right.day ? -1 : left.start - right.start));
  }

  const REASONS = {
    "dl-approved": "Absent, but your duty leave for this day is approved",
    "ml-approved": "Absent, but your medical leave for this day is approved",
    twice: "Marked twice at the same time",
    "day-off": "Absent on a day CU's calendar has no classes",
  };

  function reasonText(item) {
    return item.reason === "day-off" && item.label ? `${REASONS["day-off"]} (${item.label})` : REASONS[item.reason] || "";
  }

  api.BASELINE_VERSION = BASELINE_VERSION;
  api.capture = capture;
  api.sameView = sameView;
  api.changes = changes;
  api.suspects = suspects;
  api.reasonText = reasonText;
  api.currentMarks = currentMarks;
})(globalThis);
