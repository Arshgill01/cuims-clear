// One day on the phone: its classes with rooms, back-to-back periods joined,
// what is on now, and what skipping each one does. The verdicts are the
// Forecast planner's (forecast-model.js); nothing is worked out twice. No DOM.

(function (root) {
  const api = root.CuimsPhone || (root.CuimsPhone = {});
  const STRIP_DAYS = 8;
  const WEEKDAY_OF = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const KINDS = { L: "Lecture", P: "Lab", T: "Tutorial" };
  const VERDICTS = { planned: "can-skip", "planned-make-up": "make-up", "too-many": "attend" };

  const weekdayOf = (dayN) => WEEKDAY_OF[new Date(dayN * 86_400_000).getUTCDay()];

  function blocksOf(data, dayN) {
    const A = root.CuimsAttendance;
    const blocks = [];
    const slots = data.snapshot.slots.filter((slot) => slot.weekday === weekdayOf(dayN)).sort((a, b) => a.start - b.start);
    for (const slot of slots) {
      const subject = data.snapshot.subjects.find((entry) => A.slotBelongsTo(slot, entry));
      const key = `${A.dayKeyOf(dayN)}|${A.slotKey(subject?.code || slot.shortCode, slot.start)}`;
      const last = blocks[blocks.length - 1];
      if (last && last.end === slot.start && last.subject === subject && last.title === (subject?.title || slot.title) && last.kind === slot.kind && last.room === slot.room) {
        last.end = slot.end;
        last.keys.push(key);
        last.starts.push(slot.start);
        continue;
      }
      blocks.push({ id: key, keys: [key], starts: [slot.start], start: slot.start, end: slot.end, subject, title: subject?.title || slot.title, kind: slot.kind, kindName: KINDS[slot.kind] || "Class", room: slot.room });
    }
    return blocks;
  }

  function buildDay(data, now, { day: wanted, plan = [], goal } = {}) {
    const A = root.CuimsAttendance;
    const options = { goal: goal || data.goal, calendar: data.calendar || "cu" };
    const context = A.calendarContext(data.snapshot, options);
    const campus = A.campusParts(now);
    const today = A.dayNumber(campus.key);
    const forecast = (skips, day) => A.buildForecast(data.snapshot, null, now, { ...options, plan: skips, day });

    const strip = [];
    for (let day = today; strip.length < STRIP_DAYS - 1 && day < today + STRIP_DAYS; day += 1) {
      const off = A.noClassReason(day, context);
      const blocks = off ? [] : blocksOf(data, day);
      if (weekdayOf(day) === "sun" && !blocks.length && day !== today) continue;
      strip.push({ day, key: A.dayKeyOf(day), today: day === today, off, blocks });
    }

    // Open on today while it has something left, then on the next day with classes.
    const ahead = strip.find((entry) => entry.blocks.some((block) => !entry.today || block.end >= campus.minutes));
    const chosen = strip.find((entry) => entry.key === wanted) || ahead || strip[0];
    const base = forecast(plan, chosen.key);
    const known = new Set((base?.subjects || []).flatMap((subject) => subject.classes.map((item) => item.key)));
    const kept = plan.filter((key) => known.has(key));

    const marks = new Map();
    if (chosen.today) {
      for (const row of A.buildAnalytics(data.snapshot, now, options).subjects) for (const item of row.today) marks.set(A.slotKey(row.code, item.start), item.state);
    }
    const blocks = chosen.blocks.map((block) => {
      const states = block.starts.map((start) => marks.get(A.slotKey(block.subject?.code || "", start)));
      const state = !chosen.today ? "next" : campus.minutes >= block.end ? "past" : campus.minutes >= block.start ? "now" : "next";
      const open = block.keys.filter((key) => known.has(key));
      const skipping = open.length > 0 && open.every((key) => kept.includes(key));
      // The whole block skipped on top of the rest of the plan.
      const item = open.length ? forecast([...new Set([...kept, ...open])], chosen.key)?.plan?.classes.find((entry) => entry.key === open[0]) : null;
      return { ...block, open, state, mark: state === "past" ? states.find((entry) => entry && entry !== "pending") || "pending" : "", skipping, verdict: VERDICTS[item?.verdict] || "" };
    });

    const live = chosen.today ? blocks.find((block) => block.state === "now") : null;
    const next = blocks.find((block) => block.state === "next");
    const planner = base?.plan?.day === chosen.key ? base.plan : null;
    return {
      minutes: campus.minutes,
      strip: strip.map((entry) => ({ day: entry.day, key: entry.key, today: entry.today, off: entry.off, count: entry.blocks.length, chosen: entry === chosen, planned: entry.blocks.some((block) => block.keys.some((key) => kept.includes(key))) })),
      day: chosen.day,
      key: chosen.key,
      isToday: chosen.today,
      off: chosen.off,
      blocks,
      live,
      next,
      impact: planner?.impact || null,
      planned: kept.length,
      goal: base?.goal || A.GOALS[options.goal],
      resumes: strip.some((entry) => entry.blocks.length) ? null : A.upcomingWindow(today, context)?.starts ?? null,
    };
  }

  api.buildDay = buildDay;
})(globalThis);
