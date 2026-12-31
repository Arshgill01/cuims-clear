// Marks View, read the way CU counts it. No DOM, so the same code runs on the
// CUIMS page, in the popup, in the background and in tests.
//
// CUIMS lists every assessment at the marks it was conducted for (a surprise
// test out of 12, each MST out of 20, each experiment out of 30). CU does not
// add those up: each kind of assessment carries a fixed share of the internal
// marks, and repeats of one kind are pooled into that share (the two MSTs make
// 20 of a theory course's 40, three assignments make 10, the experiments make
// 40 however many were held). Adding the raw rows over-weights whatever is
// conducted out of more, or held more often, which is why percentages read
// from the raw totals came out wrong.
//
// So a subject's percentage here is: each kind's own percentage (marks got
// over marks conducted, which pooling leaves unchanged), weighted by its CU
// share, over the kinds held so far. For a theory course that is exactly
// CU's internal: assignment 10, surprise test 4, quiz 4, MSTs 20,
// attendance 2.
//
// Better still is the course's own scheme: each lecture plan (CUIMS's My
// Courses page) lists every assessment with its maximum and the marks it is
// weighted to, and CUIMS's Marks View names its rows the same way. Where a
// course's plan is known, adds up to 100 and has a weight for every row
// posted, each row counts at its own weight; otherwise the shares above.

(function (root) {
  const api = root.CuimsMarks || (root.CuimsMarks = {});

  // Order matters: the first match wins ("Practical Worksheet/Projects" is
  // an experiment, not a project; "Practical MST" is a lab test, not an MST).
  // `weight` is the kind's share where CU's scheme fixes it; otherwise the
  // share is one sitting's maximum (an assignment out of 10 is worth 10).
  const KINDS = [
    { key: "attendance", label: "Attendance", test: /attendance/i },
    { key: "surprise", label: "Surprise tests", test: /surprise/i, weight: 4 },
    { key: "lab-test", label: "Lab tests", test: /practical\s*mst|lab\s*mst|industry\s*aligned|mid[\s-]*term/i },
    { key: "mst", label: "MSTs", test: /\bmst\b|mid[\s-]*sem/i },
    { key: "experiment", label: "Experiments", test: /experiment|worksheet|practical\s*test/i, weight: 40 },
    { key: "quiz", label: "Quizzes", test: /quiz/i },
    { key: "assignment", label: "Assignments", test: /assignment|\bpbl\b/i },
    { key: "class", label: "Class performance", test: /class\s*performance/i },
    { key: "project", label: "Project", test: /project/i, weight: 10 },
    { key: "end-term", label: "End term", test: /end[\s-]*(sem|term)|final\s*(exam|practical)/i },
  ];

  // Aptitude and soft skills (training and development, the TDT and TDP
  // course codes) count towards the result in some programmes and not in
  // others; the student says which.
  function isSkillCourse(subject) {
    return /aptitude|soft\s*skill/i.test(subject?.title || "") || /^\d{2}TD[PT]-/i.test(subject?.code || "");
  }

  const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

  function number(text) {
    const value = clean(text);
    if (!/^-?\d+(\.\d+)?$/.test(value)) return null;
    return Number(value);
  }

  // One row of a subject's table: an assessment, a letter grade (a graded
  // course, "- Grade | - | B+"), or nothing usable yet. ABSENT counts as zero:
  // CU marks a missed test absent. Anything else unposted is left out.
  function readRow(name, maxText, gotText) {
    const label = clean(name).replace(/^-\s*/, "");
    const max = number(maxText);
    const raw = clean(gotText);
    const absent = /^ab(sent)?$/i.test(raw);
    const got = absent ? 0 : number(raw);
    if (max == null) return /^(?:[A-F][+-]?|[OPIX])$/i.test(raw) ? { grade: raw.toUpperCase() } : null;
    if (max <= 0 || got == null || got < 0) return null;
    return { name: label, max, got, absent };
  }

  function kindOf(name) {
    const found = KINDS.find((kind) => kind.test.test(name));
    if (found) return found;
    // Anything else is its own kind, repeats pooled by name without the
    // trailing number ("Write X (Soft Skills)", "Viva-2").
    const stem = clean(name).replace(/[\s-]*\(?\d+\)?\s*$/, "").trim() || clean(name);
    return { key: `other:${stem.toLowerCase()}`, label: stem };
  }

  // A subject's kinds, each with its pooled marks and its share. With
  // `weights` (one per item, from the course's plan) a kind's share is its
  // rows' weights, and each row counts at its own.
  function kindsOf(items, weights = null) {
    const groups = new Map();
    items.forEach((item, index) => {
      const kind = kindOf(item.name);
      let group = groups.get(kind.key);
      if (!group) {
        group = { key: kind.key, label: kind.label, fixed: kind.weight ?? null, got: 0, max: 0, sitting: 0, planned: 0, planPoints: 0, items: [] };
        groups.set(kind.key, group);
      }
      group.got += item.got;
      group.max += item.max;
      group.sitting = Math.max(group.sitting, item.max);
      if (weights) {
        group.planned += weights[index];
        group.planPoints += (item.got / item.max) * weights[index];
      }
      group.items.push(item);
    });
    return [...groups.values()].map(({ fixed, sitting, planned, planPoints, ...group }) => {
      const percent = (group.got / group.max) * 100;
      if (weights) return { ...group, weight: planned, guessed: false, percent, points: planPoints };
      const weight = fixed ?? sitting;
      // A kind CU's scheme does not name: its share is a guess (its maximum).
      const guessed = group.key.startsWith("other:");
      return { ...group, weight, guessed, percent, points: (group.got / group.max) * weight };
    });
  }

  // ---- a course's own scheme, from its lecture plan ----

  const nameKey = (value) => clean(value).toLowerCase().replace(/[^a-z0-9]/g, "");
  const codeKey = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  // The end-term part of a plan: "External Theory", "External Viva / Voce",
  // "End Term Hybrid Theory", "Practical Evaluations". Mid-terms are not.
  const EXTERNAL = /^external\b|\bend[\s-]*(?:term|sem)|practical\s*evaluation|\bviva\b/i;

  // A plan's assessments split into the internal ones (what Marks View
  // posts) and the end term, or null when the plan does not add up to 100
  // (a table cut short, or misread).
  function planScheme(plan) {
    const exams = (plan?.exams || []).filter((exam) => exam && clean(exam.name) && exam.max > 0 && Number.isFinite(exam.weighted) && exam.weighted >= 0);
    const sum = (list) => list.reduce((total, exam) => total + exam.weighted, 0);
    if (!exams.length || Math.abs(sum(exams) - 100) > 0.5) return null;
    const internal = exams.filter((exam) => !EXTERNAL.test(exam.name));
    const external = exams.filter((exam) => EXTERNAL.test(exam.name));
    return { internal, external, internalMax: sum(internal), externalMax: sum(external) };
  }

  // Each posted row's weight under the plan: the assessment of the same
  // name, else the one weight the plan gives every assessment of its kind
  // and maximum ("Experiment-9" when the plan lists experiments at 4.5).
  // Null when any row has none: the course then keeps CU's shares.
  function planWeights(items, scheme) {
    if (!scheme || !items.length) return null;
    const byName = new Map(scheme.internal.map((exam) => [nameKey(exam.name), exam]));
    const weights = [];
    for (const item of items) {
      let exam = byName.get(nameKey(item.name));
      if (!exam) {
        const kind = kindOf(item.name).key;
        const like = scheme.internal.filter((entry) => kindOf(entry.name).key === kind && entry.max === item.max);
        if (like.length && like.every((entry) => entry.weighted === like[0].weighted)) exam = like[0];
      }
      if (!exam) return null;
      weights.push(exam.weighted);
    }
    return weights;
  }

  // The plan for a subject: given directly, or looked up by course code in
  // My Courses' list ({ KEY: { plan } }).
  function planFor(subject, options) {
    if (options.plan) return options.plan;
    const course = options.plans?.[codeKey(subject?.code)];
    return course?.plan || null;
  }

  // A subject read for display and averaging. `counts` says whether it goes
  // into the average; `reason` says why not.
  function scoreSubject(subject, options = {}) {
    const items = (subject.items || []).filter((item) => item && item.max > 0 && Number.isFinite(item.got) && item.got >= 0);
    const known = planFor(subject, options);
    const scheme = planScheme(known);
    const weights = planWeights(items, scheme);
    const kinds = kindsOf(items, weights);
    const outOf = kinds.reduce((sum, kind) => sum + kind.weight, 0);
    const points = kinds.reduce((sum, kind) => sum + kind.points, 0);
    const raw = { got: items.reduce((sum, item) => sum + item.got, 0), max: items.reduce((sum, item) => sum + item.max, 0) };
    const skill = isSkillCourse(subject);
    let reason = "";
    if (!items.length) reason = subject.grade ? "graded" : "empty";
    else if (kinds.every((kind) => kind.key === "attendance")) reason = "attendance-only";
    else if (skill && options.includeSkills === false) reason = "skill-off";
    return {
      title: subject.title || "",
      code: subject.code || "",
      grade: subject.grade || "",
      items,
      kinds,
      skill,
      points,
      outOf,
      percent: outOf > 0 ? (points / outOf) * 100 : null,
      raw: { ...raw, percent: raw.max > 0 ? (raw.got / raw.max) * 100 : null },
      absent: items.filter((item) => item.absent).length,
      // "plan" when the course's own lecture plan weighs it, else "cu".
      scheme: weights ? "plan" : "cu",
      plan: weights ? scheme : null,
      // A plan was read for the course (used or not).
      planKnown: Boolean(known),
      counts: !reason && outOf > 0,
      reason,
    };
  }

  // Every subject, the average of the ones that count (each subject equal,
  // whatever it was conducted out of), and the raw marks added up.
  function summarize(subjects, options = {}) {
    const scored = (subjects || []).map((subject) => scoreSubject(subject, options));
    const counted = scored.filter((subject) => subject.counts);
    const raw = counted.reduce((sum, subject) => ({ got: sum.got + subject.raw.got, max: sum.max + subject.raw.max }), { got: 0, max: 0 });
    return {
      subjects: scored,
      counted: counted.length,
      average: counted.length ? counted.reduce((sum, subject) => sum + subject.percent, 0) / counted.length : null,
      raw: { ...raw, percent: raw.max > 0 ? (raw.got / raw.max) * 100 : null },
      assessments: counted.reduce((sum, subject) => sum + subject.items.length, 0),
      skills: scored.filter((subject) => subject.skill).length,
    };
  }

  // ---- Marks View HTML (background reads and tests) ----

  function decode(value) {
    return String(value || "")
      .replace(/&nbsp;/g, " ")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
      .replace(/&amp;/g, "&");
  }

  const text = (html) => clean(decode(String(html || "").replace(/<[^>]+>/g, " ")));

  // "Computer Networks (24CST-302)"
  function splitTitle(value) {
    const match = clean(value).match(/^([\s\S]*?)\s*\(([A-Z0-9-]{2,})\)\s*$/i);
    return match ? { title: match[1], code: match[2].toUpperCase() } : { title: clean(value), code: "" };
  }

  // The session dropdown: CUIMS offers the current and the previous one.
  function parseSessions(html) {
    const select = String(html || "").match(/<select\b[^>]*name="[^"]*ddlCAndPSession"[^>]*>([\s\S]*?)<\/select>/i);
    if (!select) return [];
    return [...select[1].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map(([, attrs, label]) => ({
      value: decode(attrs.match(/\bvalue\s*=\s*"([^"]*)"/i)?.[1] || ""),
      label: text(label),
      selected: /\bselected\b/i.test(attrs),
    }));
  }

  // Each accordion header and the table in the panel after it.
  function parseMarksPage(html) {
    const source = String(html || "");
    const start = source.search(/<div\b[^>]*\bid="accordion"/i);
    const subjects = [];
    if (start >= 0) {
      const parts = source.slice(start).split(/<h3\b[^>]*>/i).slice(1);
      for (const part of parts) {
        const end = part.indexOf("</h3>");
        if (end < 0) continue;
        const subject = { ...splitTitle(text(part.slice(0, end))), items: [], grade: "" };
        const body = part.slice(end).split(/<\/table>/i)[0];
        for (const [, row] of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
          const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => text(cell[1]));
          if (cells.length < 3) continue;
          const read = readRow(cells[0], cells[cells.length - 2], cells[cells.length - 1]);
          if (read?.grade) subject.grade = read.grade;
          else if (read) subject.items.push(read);
        }
        if (subject.title) subjects.push(subject);
      }
    }
    const sessions = parseSessions(source);
    const session = sessions.find((entry) => entry.selected) || sessions[0] || null;
    return { sessions, session, subjects };
  }

  // ---- course type and the end-term exam ----

  // CU's split of a course's 100 marks (System of Evaluation): theory is 40
  // internal and 60 in the end-term exam, practical 60 and 40. A course with
  // both MSTs and experiments (hybrid) has no single split, so it gets none.
  const SPLITS = { theory: { internal: 40, external: 60 }, practical: { internal: 60, external: 40 } };

  function courseType(subject) {
    // Aptitude and soft skills have quizzes and assignments too, but not a
    // theory course's split.
    if (isSkillCourse(subject)) return "skills";
    const keys = new Set(kindsOf((subject?.items || []).filter((item) => item && item.max > 0)).map((kind) => kind.key));
    const theory = ["mst", "surprise", "quiz", "assignment"].some((key) => keys.has(key));
    const practical = ["experiment", "lab-test"].some((key) => keys.has(key));
    if (theory && practical) return "hybrid";
    if (practical) return "practical";
    if (theory) return "theory";
    return "";
  }

  // One line on how a subject's figure is made, for its "How it adds up".
  const SCHEME_NOTES = {
    theory: "Theory: CU's internal 40 (assignment 10, surprise test 4, quiz 4, MSTs 20, attendance 2), out of the kinds held so far. The end-term exam is the other 60.",
    practical: "Practical: experiments share 40, lab tests and the rest count at their own maximum. The end-term practical is the other 40.",
    hybrid: "Theory and lab in one course: each kind at its CU share, or its own maximum where CU's scheme has none. CU publishes no single split for these, so no end-term figure.",
    skills: "Aptitude / Soft Skills: each kind counts at its own maximum. Whether it counts towards your result depends on your programme (the switch above).",
  };

  function schemeNote(subject) {
    const score = subject?.kinds ? subject : scoreSubject(subject);
    if (score.plan) {
      // The plan's internal assessments by kind: "Assignments 6 · MSTs 10 …".
      const parts = kindsOf(score.plan.internal.map((exam) => ({ name: exam.name, max: exam.max, got: 0 })), score.plan.internal.map((exam) => exam.weighted)).map((kind) => `${kind.label} ${round2(kind.weight)}`);
      const end = score.plan.externalMax > 0 ? ` The end term is the other ${round2(score.plan.externalMax)}.` : "";
      return `From this course's lecture plan: internal ${round2(score.plan.internalMax)} (${parts.join(" · ")}), out of the assessments held so far.${end}`;
    }
    const type = courseType(subject);
    const guessed = score.kinds.filter((kind) => kind.guessed).map((kind) => kind.label);
    const base = SCHEME_NOTES[type] || "Each kind counts at its own maximum.";
    const own = !score.code ? "" : score.planKnown ? " Its lecture plan doesn't give a weight for every assessment here, so these shares instead." : " Read the lecture plans on CUIMS's My Courses page for this course's own weights.";
    return `${base}${guessed.length ? ` Not in CU's scheme, so counted at its maximum: ${guessed.join(", ")}.` : ""}${own}`;
  }

  // What the end-term exam needs for a course total of each target, if the
  // rest of the internal marks go as they have so far (the internal is the
  // subject's weighted percentage of its internal share). `null` when the
  // split is unknown; per target, `need` is marks out of the exam's maximum,
  // 0 when the internal alone gets there, and `reach` false when even full
  // marks would not.
  function endTermNeeds(subject, targets = [40, 60, 75, 90]) {
    const score = subject?.kinds ? subject : scoreSubject(subject);
    // The course's own plan, when it names an end term; else CU's split.
    const split = score.plan?.externalMax > 0 ? { internal: score.plan.internalMax, external: score.plan.externalMax } : SPLITS[courseType(subject)];
    if (!split || score.percent == null) return null;
    const internal = (score.percent / 100) * split.internal;
    return {
      type: courseType(subject),
      scheme: score.plan?.externalMax > 0 ? "plan" : "cu",
      internalMax: split.internal,
      external: split.external,
      internal,
      targets: targets.map((total) => {
        const need = Math.max(0, Math.ceil(total - internal - 1e-9));
        return { total, need, reach: need <= split.external };
      }),
    };
  }

  // ---- Result (result.aspx): grades, SGPA and CGPA ----

  // CU's ten-point letters. Checked against a real transcript: every
  // semester's SGPA and the CGPA come out exactly with these. E and I are
  // CU's 0-point reappear/incomplete letters; Qualified carries no point.
  const GRADE_POINTS = { O: 10, "A+": 10, A: 9, "B+": 8, B: 7, "C+": 6, C: 5, D: 4, P: 4, F: 0, E: 0, I: 0 };
  const FAIL_GRADES = new Set(["AB", "ABSENT", "DETAINED", "DT", "FAIL", "UMC", "NC"]);
  const PASS_GRADE_RE = /^(?:qualified|completed|satisfactory|exempted|pass(?:ed)?|s)$/i;
  const PENDING_GRADE_RE = /^(?:-|-{2,3}|n\/?a|r\.?[la]\.?|rw|r|w)$|\b(?:await|pending|withheld|in\s*progress|under\s*process)\b/i;

  function gradePoints(grade) {
    const key = clean(grade).toUpperCase();
    return key in GRADE_POINTS ? GRADE_POINTS[key] : null;
  }

  function gradeKind(grade) {
    const key = clean(grade).toUpperCase();
    if (!key) return "pending";
    if (key in GRADE_POINTS) return "graded";
    if (FAIL_GRADES.has(key)) return "fail";
    if (PASS_GRADE_RE.test(key)) return "pass";
    if (PENDING_GRADE_RE.test(key)) return "pending";
    return "pending";
  }

  // Only accept an official SGPA/CGPA from CUIMS when it is in [0, 10] and
  // not a 0.00 placeholder (0 is valid only when graded credits exist with 0
  // grade points).
  function validOfficialGpa(raw, points, gradedCr) {
    if (raw == null || !Number.isFinite(raw) || raw < 0 || raw > 10) return null;
    if (raw === 0 && !(gradedCr > 0 && points === 0)) return null;
    return raw;
  }

  // A result table's columns, from its header row. Final has subject code,
  // name, credits and grade; the Session view puts internal and external
  // marks before the credits.
  function resultColumns(cells) {
    const at = (pattern) => cells.findIndex((cell) => pattern.test(cell));
    const found = { code: at(/^(?:subject|course)\s*code$/i), title: at(/^(?:subject|course)\s*name$/i), credits: at(/^credits?$/i), grade: at(/^grade$/i) };
    return Object.values(found).every((index) => index >= 0) ? found : null;
  }

  // Each semester block: "Semester : 4  SGPA : 7.74", then its table of
  // subjects (resultColumns). CGPA sits above them, on Final only.
  function parseResultPage(html) {
    const source = String(html || "");
    const rawCgpa = number(text(source.match(/id="[^"]*_lblCGPA"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || ""));
    const cgpa = rawCgpa != null && rawCgpa >= 0 && rawCgpa <= 10 ? rawCgpa : null;
    const bySem = new Map();
    const unnumbered = [];
    for (const part of source.split(/id="[^"]*dlResult_div_sticky_\d+"/i).slice(1)) {
      const sem = number(text(part.match(/_lblSem_\d+"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || ""));
      const headerText = text(`<div ${part.split(/<\/div>/i)[0]}`);
      const rawSgpa = number(headerText.match(/SGPA\s*:\s*(-?[\d.]+)/i)?.[1] || "");
      const sgpa = rawSgpa != null && rawSgpa >= 0 && rawSgpa <= 10 ? rawSgpa : null;
      const courses = [];
      let columns = { code: 0, title: 1, credits: 2, grade: 3 };
      for (const [, row] of part.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => text(cell[1]));
        const header = resultColumns(cells);
        if (header) {
          columns = header;
          continue;
        }
        if (cells.length <= Math.max(...Object.values(columns))) continue;
        const code = cells[columns.code].toUpperCase();
        const title = cells[columns.title];
        if (!code && !title) continue;
        const rawCredits = number(cells[columns.credits]);
        const credits = rawCredits != null && rawCredits >= 0 ? rawCredits : null;
        courses.push({ code, title, credits, grade: cells[columns.grade] });
      }
      if (sem == null && !courses.length) continue;
      if (sem == null) {
        unnumbered.push({ sem: null, sgpa, courses });
        continue;
      }
      if (!bySem.has(sem)) {
        // Deduplicate any repeated course code within the same block, keeping latest non-pending grade.
        const deduped = [];
        const indexByKey = new Map();
        for (const course of courses) {
          const k = codeKey(course.code) || nameKey(course.title);
          if (k && indexByKey.has(k)) {
            const idx = indexByKey.get(k);
            const prev = deduped[idx];
            const incomingPending = gradeKind(course.grade) === "pending";
            deduped[idx] = {
              code: course.code || prev.code,
              title: course.title || prev.title,
              credits: course.credits ?? prev.credits,
              grade: !incomingPending || gradeKind(prev.grade) === "pending" ? course.grade : prev.grade,
            };
          } else {
            if (k) indexByKey.set(k, deduped.length);
            deduped.push(course);
          }
        }
        bySem.set(sem, { sem, sgpa, courses: deduped, indexByKey });
      } else {
        const entry = bySem.get(sem);
        let gradeChanged = false;
        for (const course of courses) {
          const k = codeKey(course.code) || nameKey(course.title);
          if (k && entry.indexByKey.has(k)) {
            const idx = entry.indexByKey.get(k);
            const prev = entry.courses[idx];
            const incomingPending = gradeKind(course.grade) === "pending";
            const nextGrade = !incomingPending || gradeKind(prev.grade) === "pending" ? course.grade : prev.grade;
            if (nextGrade !== prev.grade) gradeChanged = true;
            entry.courses[idx] = {
              code: course.code || prev.code,
              title: course.title || prev.title,
              credits: course.credits ?? prev.credits,
              grade: nextGrade,
            };
          } else {
            if (k) entry.indexByKey.set(k, entry.courses.length);
            entry.courses.push(course);
            if (gradeKind(course.grade) !== "pending") gradeChanged = true;
          }
        }
        if (sgpa != null && sgpa > 0) entry.sgpa = sgpa;
        else if (gradeChanged) entry.sgpa = null;
        else if (entry.sgpa == null && sgpa != null) entry.sgpa = sgpa;
      }
    }
    const semesters = [
      ...[...bySem.values()].map(({ sem, sgpa, courses }) => ({ sem, sgpa, courses })),
      ...unnumbered,
    ].sort((left, right) => (left.sem ?? 0) - (right.sem ?? 0));
    return { cgpa, semesters };
  }

  // CU posts a new semester under Result Type "Session" (Dec-2026, say) well
  // before Final lists it. The exam session results are out for, or due next,
  // at a given time: December's until May, then May's until December.
  function resultSessionAt(at) {
    const date = new Date(at);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    if (month === 12) return `${year}-12`;
    return month >= 5 ? `${year}-05` : `${year - 1}-12`;
  }

  // The Session list's value for that session ("26271" for "Dec-2026"). The
  // supplementary ones beside it ("July-2026", "May-2025(I)") never match.
  function sessionOption(options, session) {
    const months = { may: "05", dec: "12" };
    const match = (options || []).find((option) => {
      const [, month, year] = clean(option.label).match(/^(may|dec)[a-z]*-(\d{4})$/i) || [];
      return month && `${year}-${months[month.toLowerCase()]}` === session;
    });
    return match?.value || "";
  }

  // The session whose view is worth reading after Final, or "" when Final
  // already lists the semester that session was seen to hold.
  function sessionToRead(saved, final, at) {
    const session = resultSessionAt(at);
    const known = saved?.session;
    return known?.id === session && final.semesters.some((sem) => sem.sem === known.sem) ? "" : session;
  }

  // Final, with the newer semesters only a Session view has shown (`saved`
  // ones, then those in `read`) marked `session`. Final wins once it lists one.
  function joinSession(final, saved, read) {
    const closed = (final?.semesters || []).filter((sem) => !sem.session);
    const last = Math.max(0, ...closed.map((sem) => sem.sem ?? 0));
    const open = new Map();
    for (const sem of [...(saved?.semesters || []).filter((entry) => entry.session), ...(read?.semesters || [])]) {
      if (sem.sem > last && analyzeSemester(sem).published) open.set(sem.sem, { ...sem, session: true });
    }
    return { cgpa: final?.cgpa ?? null, semesters: [...closed, ...[...open.values()].sort((left, right) => left.sem - right.sem)] };
  }

  // Credits that carry a grade point ("Qualified" and the like do not).
  function gradedCredits(courses) {
    return (courses || []).reduce((sum, course) => {
      const cr = course?.credits;
      return gradePoints(course?.grade) != null && cr != null && cr > 0 ? sum + cr : sum;
    }, 0);
  }

  function pointsOf(courses) {
    return (courses || []).reduce((sum, course) => {
      const pts = gradePoints(course?.grade);
      const cr = course?.credits;
      return pts != null && cr != null && cr > 0 ? sum + pts * cr : sum;
    }, 0);
  }

  function analyzeSemester(semester) {
    const courses = semester?.courses || [];
    let gradedCr = 0;
    let points = 0;
    let gradedCount = 0;
    let failedCount = 0;
    let passCount = 0;
    let pendingCount = 0;
    for (const course of courses) {
      const kind = gradeKind(course?.grade);
      const pts = gradePoints(course?.grade);
      const hasCr = course?.credits != null && Number.isFinite(course.credits) && course.credits > 0;
      const zeroCr = course?.credits === 0;
      if (kind === "graded") {
        if (pts === 0) failedCount += 1;
        if (hasCr) {
          gradedCr += course.credits;
          points += pts * course.credits;
          gradedCount += 1;
        } else if (zeroCr) {
          if (pts > 0) passCount += 1;
        } else if (pts > 0) {
          pendingCount += 1;
        }
      } else if (kind === "fail") {
        failedCount += 1;
      } else if (kind === "pass") {
        passCount += 1;
      } else {
        pendingCount += 1;
      }
    }
    const officialSgpa = pendingCount > 0 && semester?.sgpa === 0 ? null : validOfficialGpa(semester?.sgpa, points, gradedCr);
    const computedSgpa = gradedCr > 0 ? points / gradedCr : null;
    const sgpa = officialSgpa ?? computedSgpa;
    const sgpaProvisional = officialSgpa == null && computedSgpa != null;
    const partial = pendingCount > 0;
    const provisional = officialSgpa == null || partial;
    const allPassed = failedCount === 0 && pendingCount === 0 && (gradedCr > 0 || passCount > 0);
    const published = gradedCr > 0 || passCount > 0 || failedCount > 0;
    return {
      sem: semester?.sem ?? null,
      session: Boolean(semester?.session),
      courses,
      gradedCr,
      points,
      gradedCount,
      failedCount,
      passCount,
      pendingCount,
      officialSgpa,
      computedSgpa,
      sgpa,
      sgpaProvisional,
      partial,
      provisional,
      allPassed,
      published,
    };
  }

  // Shared official-vs-provisional resolution used by latestSemester, pastOf,
  // and cgpaPlan so 0.00 placeholders and stale prior-semester CGPAs never
  // leak into any surface.
  function resolveResult(result) {
    const analyzed = (result?.semesters || [])
      .map(analyzeSemester)
      .filter((sem) => sem.published)
      .sort((left, right) => (left.sem ?? 0) - (right.sem ?? 0));
    if (!analyzed.length) return null;
    const latest = analyzed[analyzed.length - 1];
    const prior = analyzed.slice(0, -1);
    const priorCredits = prior.reduce((sum, sem) => sum + sem.gradedCr, 0);
    const priorPoints = prior.reduce((sum, sem) => sum + sem.points, 0);
    const totalCredits = priorCredits + latest.gradedCr;
    const totalPoints = priorPoints + latest.points;
    const priorComputedCgpa = priorCredits > 0 ? priorPoints / priorCredits : null;
    const computedCgpa = totalCredits > 0 ? totalPoints / totalCredits : null;

    const rawOfficialCgpa = validOfficialGpa(result?.cgpa, totalPoints, totalCredits);
    const cgpaStale =
      rawOfficialCgpa != null &&
      (latest.session || // Final's CGPA, from before this semester
        latest.sgpaProvisional ||
        (priorCredits > 0 &&
          priorComputedCgpa != null &&
          computedCgpa != null &&
          Math.abs(rawOfficialCgpa - priorComputedCgpa) <= 0.02 &&
          Math.abs(rawOfficialCgpa - computedCgpa) > 0.04));

    const officialCgpa = cgpaStale ? null : rawOfficialCgpa;
    const allPriorOfficial = prior.length > 0 && prior.every((sem) => sem.officialSgpa != null && !sem.partial);

    let cgpaBefore;
    let cgpa;
    let cgpaProvisional;
    if (officialCgpa != null) {
      cgpaBefore = priorComputedCgpa;
      cgpa = officialCgpa;
      cgpaProvisional = false;
    } else {
      cgpaBefore =
        allPriorOfficial &&
        rawOfficialCgpa != null &&
        (latest.sgpaProvisional || latest.session) &&
        priorComputedCgpa != null &&
        Math.abs(rawOfficialCgpa - priorComputedCgpa) <= 0.05
          ? rawOfficialCgpa
          : priorComputedCgpa;
      cgpa =
        totalCredits > 0
          ? ((cgpaBefore != null ? cgpaBefore * priorCredits : priorPoints) + latest.points) / totalCredits
          : rawOfficialCgpa;
      cgpaProvisional = cgpa != null;
    }

    return {
      analyzed,
      latest,
      prior,
      priorCredits,
      priorPoints,
      totalCredits,
      totalPoints,
      computedCgpa,
      officialCgpa,
      cgpaBefore,
      cgpa,
      cgpaProvisional,
    };
  }

  // The SGPA this semester needs for each target CGPA, over `credits` this
  // semester (by default the last semester's). Answers the CGPA CUIMS
  // states (or the one the grades give), the credits counted so far, and
  // per target the SGPA needed and whether 10 can reach it.
  function cgpaPlan(result, { credits = 0, targets = [] } = {}) {
    const resolved = resolveResult(result);
    if (!resolved || !(resolved.totalCredits > 0)) return null;
    const done = resolved.totalCredits;
    const computed = resolved.computedCgpa;
    const cgpa = resolved.cgpa;
    const gradedSems = resolved.analyzed.filter((sem) => sem.gradedCr > 0);
    const last = gradedSems.at(-1);
    const now = credits > 0 ? credits : last?.gradedCr || 0;
    if (!(now > 0)) return null;
    const step = (value) => Math.round(value * 100) / 100;
    const wanted = targets.length ? targets : [cgpa, ...[0.1, 0.25, 0.5].map((up) => step(cgpa + up))].filter((value, index, all) => value <= 10 && all.indexOf(value) === index);
    return {
      cgpa,
      computed,
      credits: done,
      now,
      basis: credits > 0 ? "given" : `semester ${last?.sem ?? ""}`.trim(),
      targets: wanted.map((target) => {
        const sgpa = (target * (done + now) - cgpa * done) / now;
        return { target, sgpa: Math.max(0, sgpa), reach: sgpa <= 10 + 1e-9 };
      }),
    };
  }

  // ---- GPA calculator ----

  // The letters the calculator offers, best first. "O" and "P" stay readable
  // in a Result, but CU's scale as students know it is these eight.
  const GRADE_SCALE = ["A+", "A", "B+", "B", "C+", "C", "D", "F"];

  // A typed field: "4", " 3.5 " -> a number; "", "4.", "x" -> null.
  function typed(value) {
    const raw = String(value ?? "").trim();
    if (!/^\d+(?:\.\d+)?$/.test(raw)) return null;
    return Number(raw);
  }

  // One semester from rows of { credits, grade } as typed. A row counts once
  // it has credits above zero and a letter; F counts at zero. `typedCredits`
  // is every credit typed (graded or not), which is what a target plans over.
  function sgpaOf(rows) {
    let credits = 0;
    let points = 0;
    let counted = 0;
    let partial = 0;
    let typedCredits = 0;
    for (const row of rows || []) {
      const value = typed(row?.credits);
      const valid = value != null && value > 0 && value <= 40;
      const point = gradePoints(row?.grade);
      if (valid) typedCredits += value;
      if (valid && point != null) {
        credits += value;
        points += value * point;
        counted += 1;
      } else if (valid || point != null) partial += 1;
    }
    return { sgpa: credits > 0 ? points / credits : null, credits, points, counted, partial, typedCredits };
  }

  // What came before this semester: CUIMS's Result when it has graded
  // credits (its stated CGPA wins over the grades when valid and non-stale,
  // like cgpaPlan), or the semesters the student typed as { sgpa, credits }.
  function pastOf(result, manual = []) {
    const resolved = resolveResult(result);
    if (resolved && resolved.totalCredits > 0) {
      const cgpa = resolved.cgpa;
      return {
        source: "cuims",
        credits: resolved.totalCredits,
        points: cgpa * resolved.totalCredits,
        cgpa,
        cgpaProvisional: resolved.cgpaProvisional,
        semesters: resolved.analyzed
          .filter((sem) => sem.gradedCr > 0)
          .map((sem) => ({ sem: sem.sem, sgpa: sem.sgpa, credits: sem.gradedCr, sgpaProvisional: sem.sgpaProvisional })),
      };
    }
    let total = 0;
    let points = 0;
    const kept = [];
    for (const row of manual || []) {
      const sgpa = typed(row?.sgpa);
      const value = typed(row?.credits);
      if (sgpa == null || sgpa > 10 || value == null || value <= 0 || value > 60) continue;
      total += value;
      points += sgpa * value;
      kept.push({ sgpa, credits: value });
    }
    return { source: total > 0 ? "typed" : "none", credits: total, points, cgpa: total > 0 ? points / total : null, semesters: kept };
  }

  // This semester against what came before: the CGPA it leaves, and the
  // SGPA a target CGPA needs over every credit typed this semester.
  function gpaOutlook(past, semester, target) {
    const after = semester.credits > 0 ? (past.points + semester.points) / (past.credits + semester.credits) : null;
    const goal = typed(target);
    let need = null;
    if (goal != null && goal <= 10 && past.credits > 0 && semester.typedCredits > 0) {
      const sgpa = (goal * (past.credits + semester.typedCredits) - past.points) / semester.typedCredits;
      need = { target: goal, sgpa: Math.max(0, sgpa), reach: sgpa <= 10 + 1e-9, over: semester.typedCredits };
    }
    return { before: past.cgpa, after, change: after != null && past.cgpa != null ? after - past.cgpa : null, need };
  }

  // The calculator's first rows: this session's subjects that the Result
  // has not graded yet, from whichever list (Marks View, the attendance
  // report) names the most; the first wins a tie.
  function gpaSeed(result, subjectLists = []) {
    const key = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const graded = new Set(
      (result?.semesters || []).flatMap((semester) =>
        (semester.courses || [])
          .filter((course) => gradeKind(course?.grade) !== "pending")
          .map((course) => key(course.code)),
      ),
    );
    let best = [];
    for (const list of subjectLists) {
      const seen = new Set();
      const rows = [];
      for (const subject of list || []) {
        const code = key(subject?.code);
        const title = clean(subject?.title || "");
        if (!title || (code && (graded.has(code) || seen.has(code)))) continue;
        if (code) seen.add(code);
        rows.push({ title, code: String(subject.code || ""), credits: "", grade: "" });
      }
      if (rows.length > best.length) best = rows;
    }
    return best;
  }

  // "CurrentSession-26271" -> "Current session"
  function sessionName(session) {
    const label = String(session?.label || "");
    if (/^current/i.test(label)) return "Current session";
    if (/^previous/i.test(label)) return "Previous session";
    return label || "Session";
  }

  // 87.25 -> "87.3"; one decimal everywhere, rounded half up.
  function formatPercent(value) {
    return value == null || !Number.isFinite(value) ? "—" : (Math.round(value * 10) / 10).toFixed(1);
  }

  const round2 = (value) => String(Math.round(value * 100) / 100);

  // Good, fair or low, for a share of marks.
  const band = (percent) => (percent == null ? "" : percent >= 80 ? "good" : percent >= 55 ? "fair" : "low");

  // Tone for a letter grade on Result cards and tables.
  function gradeBand(grade) {
    const key = clean(grade).toUpperCase();
    if (key === "O" || key === "A+" || key === "A") return "good";
    if (key === "B+" || key === "B") return "ok";
    if (key === "C+" || key === "C" || key === "D" || key === "P") return "warn";
    const kind = gradeKind(key);
    if (kind === "fail" || (kind === "graded" && GRADE_POINTS[key] === 0)) return "bad";
    return "quiet";
  }

  // The latest published semester in a saved Result, with prior-CGPA context
  // and official-vs-provisional resolution for staged releases.
  function latestSemester(result) {
    const resolved = resolveResult(result);
    if (!resolved) return null;
    const { latest } = resolved;
    return {
      sem: latest.sem,
      sgpa: latest.sgpa,
      credits: latest.gradedCr,
      points: latest.points,
      courses: latest.courses,
      cgpa: resolved.cgpa,
      cgpaBefore: resolved.cgpaBefore,
      cgpaDelta: latest.gradedCr > 0 && resolved.cgpa != null && resolved.cgpaBefore != null ? resolved.cgpa - resolved.cgpaBefore : null,
      totalCredits: resolved.totalCredits,
      semestersCount: resolved.analyzed.length,
      allPassed: latest.allPassed,
      failed: latest.failedCount,
      sgpaProvisional: latest.sgpaProvisional,
      cgpaProvisional: resolved.cgpaProvisional,
      provisional: latest.provisional || resolved.cgpaProvisional,
      partial: latest.partial,
      pendingCount: latest.pendingCount,
      gradedCount: latest.gradedCount,
      officialSgpa: latest.officialSgpa,
      officialCgpa: resolved.officialCgpa,
      semesters: resolved.analyzed
        .filter((sem) => sem.gradedCr > 0)
        .map((sem) => ({
          sem: sem.sem,
          sgpa: sem.sgpa,
          credits: sem.gradedCr,
          sgpaProvisional: sem.sgpaProvisional,
        })),
    };
  }

  // Compare a saved GPA calculator prediction ({ rows }) with a semester
  // result ({ sem, sgpa, courses }). Matches by course code first, then
  // normalized title. Null when no predicted course matches.
  function comparePrediction(calc, semester) {
    const predictedRows = (calc?.rows || []).filter((row) => row && gradePoints(row.grade) != null);
    const official = (semester?.courses || []).filter((course) => gradePoints(course.grade) != null);
    if (!predictedRows.length || !official.length) return null;
    const used = new Set();
    const matched = [];
    for (const course of official) {
      const cCode = codeKey(course.code);
      const cName = nameKey(course.title);
      let index = cCode ? predictedRows.findIndex((row, i) => !used.has(i) && codeKey(row.code) === cCode) : -1;
      if (index < 0 && cName) index = predictedRows.findIndex((row, i) => !used.has(i) && nameKey(row.title) === cName);
      if (index < 0) continue;
      used.add(index);
      const row = predictedRows[index];
      const predPts = gradePoints(row.grade);
      const actPts = gradePoints(course.grade);
      matched.push({
        code: course.code,
        title: course.title,
        credits: course.credits,
        predicted: clean(row.grade).toUpperCase(),
        actual: clean(course.grade).toUpperCase(),
        predictedPoints: predPts,
        actualPoints: actPts,
        diff: actPts - predPts,
      });
    }
    if (!matched.length) return null;
    const matchedCredits = matched.reduce((sum, row) => sum + (row.credits > 0 ? row.credits : 0), 0);
    const predictedSgpa =
      matchedCredits > 0
        ? matched.reduce((sum, row) => sum + (row.credits > 0 ? row.predictedPoints * row.credits : 0), 0) / matchedCredits
        : null;
    const officialCredits = gradedCredits(official);
    const officialSgpa = validOfficialGpa(semester?.sgpa, pointsOf(official), officialCredits);
    const actualSgpa =
      matched.length === official.length && officialSgpa != null
        ? officialSgpa
        : matchedCredits > 0
          ? matched.reduce((sum, row) => sum + (row.credits > 0 ? row.actualPoints * row.credits : 0), 0) / matchedCredits
          : officialCredits > 0
            ? pointsOf(official) / officialCredits
            : null;
    const exact = matched.filter((row) => row.diff === 0).length;
    const higher = matched.filter((row) => row.diff > 0).length;
    const lower = matched.filter((row) => row.diff < 0).length;
    const bestSurprise = [...matched].filter((row) => row.diff > 0).sort((a, b) => b.diff - a.diff || (b.credits || 0) - (a.credits || 0))[0] || null;
    const biggestDrop = [...matched].filter((row) => row.diff < 0).sort((a, b) => a.diff - b.diff || (b.credits || 0) - (a.credits || 0))[0] || null;
    return {
      sem: semester.sem,
      matched: matched.length,
      total: official.length,
      predictedSgpa,
      actualSgpa,
      sgpaDelta: predictedSgpa != null && actualSgpa != null ? actualSgpa - predictedSgpa : null,
      exact,
      higher,
      lower,
      bestSurprise,
      biggestDrop,
      rows: matched,
    };
  }

  // Pair weighted internal marks (across any saved Marks View session) with
  // a semester's final grades, so students can see how CU's relative grading
  // landed relative to their internals.
  function internalsDecoder(marksSaved, semester, options = {}) {
    const courses = semester?.courses || [];
    const sessions = Object.values(marksSaved?.sessions || {});
    if (!courses.length || !sessions.length) return [];
    // Pick the saved Marks View session that matches the most courses in this semester.
    let bestMap = new Map();
    for (const session of sessions) {
      const map = new Map();
      for (const subject of session?.subjects || []) {
        const key = codeKey(subject.code);
        if (key && courses.some((course) => codeKey(course.code) === key)) map.set(key, subject);
      }
      if (map.size > bestMap.size) bestMap = map;
    }
    if (!bestMap.size) return [];
    const out = [];
    for (const course of courses) {
      const subject = bestMap.get(codeKey(course.code));
      if (!subject) continue;
      const score = scoreSubject(subject, { includeSkills: options.includeSkills !== false, plans: options.plans });
      if (!score.items.length || score.percent == null) continue;
      out.push({
        code: course.code,
        title: course.title || subject.title,
        credits: course.credits,
        grade: course.grade,
        band: gradeBand(course.grade),
        points: score.points,
        outOf: score.outOf,
        percent: score.percent,
        type: courseType(subject),
        scheme: score.scheme,
      });
    }
    return out.sort((left, right) => right.percent - left.percent);
  }

  api.KINDS = KINDS;
  api.isSkillCourse = isSkillCourse;
  api.readRow = readRow;
  api.kindOf = kindOf;
  api.scoreSubject = scoreSubject;
  api.planScheme = planScheme;
  api.summarize = summarize;
  api.splitTitle = splitTitle;
  api.parseSessions = parseSessions;
  api.parseMarksPage = parseMarksPage;
  api.sessionName = sessionName;
  api.courseType = courseType;
  api.schemeNote = schemeNote;
  api.endTermNeeds = endTermNeeds;
  api.SPLITS = SPLITS;
  api.GRADE_POINTS = GRADE_POINTS;
  api.gradePoints = gradePoints;
  api.gradeKind = gradeKind;
  api.gradeBand = gradeBand;
  api.validOfficialGpa = validOfficialGpa;
  api.parseResultPage = parseResultPage;
  api.sessionOption = sessionOption;
  api.sessionToRead = sessionToRead;
  api.joinSession = joinSession;
  api.gradedCredits = gradedCredits;
  api.cgpaPlan = cgpaPlan;
  api.latestSemester = latestSemester;
  api.comparePrediction = comparePrediction;
  api.internalsDecoder = internalsDecoder;
  api.GRADE_SCALE = GRADE_SCALE;
  api.typedNumber = typed;
  api.sgpaOf = sgpaOf;
  api.pastOf = pastOf;
  api.gpaOutlook = gpaOutlook;
  api.gpaSeed = gpaSeed;
  api.formatPercent = formatPercent;
  api.round2 = round2;
  api.band = band;
})(globalThis);
