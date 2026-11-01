// LMS deadlines: what Moodle's own Timeline block lists (assignments due,
// quizzes closing), from its calendar web service. No DOM, so the popup,
// the background and tests share it.

(function (root) {
  const api = root.CuimsDeadlines || (root.CuimsDeadlines = {});
  const ORIGIN = "https://lms.cuchd.in";
  const SERVICE = "core_calendar_get_action_events_by_timesort";
  const DAY = 86_400_000;
  // How far back the read starts: an overdue item stays listed while Moodle
  // still offers its action (unsubmitted, still accepting).
  const LOOKBACK_DAYS = 14;
  const KINDS = { assign: "Assignment", quiz: "Quiz", forum: "Forum", lesson: "Lesson", workshop: "Workshop", choice: "Choice", feedback: "Feedback", scorm: "SCORM", h5pactivity: "H5P" };

  // The page's session key, from M.cfg or the logout link.
  function sesskeyOf(html) {
    const text = String(html || "");
    return text.match(/"sesskey"\s*:\s*"([A-Za-z0-9]{6,})"/)?.[1] || text.match(/logout\.php\?sesskey=([A-Za-z0-9]{6,})/)?.[1] || "";
  }

  function serviceUrl(sesskey) {
    return `${ORIGIN}/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=${SERVICE}`;
  }

  function serviceBody(now = Date.now()) {
    return JSON.stringify([{ index: 0, methodname: SERVICE, args: { limitnum: 50, timesortfrom: Math.floor((now - LOOKBACK_DAYS * DAY) / 1000), limittononsuspendedevents: true } }]);
  }

  // "24SMT-341_24BCS_KRG-601A_ALL :: PROBABILITY AND STATISTICS" ->
  // { code: "24SMT-341", title: "Probability and Statistics" }
  function courseOf(fullname) {
    const original = String(fullname || "").replace(/\s+/g, " ").trim();
    const [prefix, ...parts] = original.split(/\s*::\s*/);
    const code = prefix.match(/(?:^|_)(\d{2}[A-Z]{2,5}-\d{3})(?=_|$)/i)?.[1].toUpperCase() || "";
    const name = parts.join(" :: ") || original;
    const title = name !== name.toUpperCase()
      ? name
      : name.toLowerCase().replace(/\b[a-z]+\b/g, (word) => (/^(ii|iii|iv|vi|vii|viii|ix|ai|iot|dbms|html|css|sql)$/.test(word) ? word.toUpperCase() : /^(and|of|in|for|the|to|with)$/.test(word) ? word : word[0].toUpperCase() + word.slice(1))).replace(/^[a-z]/, (c) => c.toUpperCase());
    return { code, title };
  }

  const safeUrl = (value) => {
    try {
      const url = new URL(value);
      return url.origin === ORIGIN ? url.href : "";
    } catch {
      return "";
    }
  };

  // Moodle's answer ([{ error, data: { events } }]) as plain deadlines,
  // soonest first. The same activity listed for several groups at the same
  // time is one deadline. Answers null when the answer is not the service's.
  function normalize(payload) {
    const first = Array.isArray(payload) ? payload[0] : null;
    if (!first || first.error || !Array.isArray(first.data?.events)) return null;
    const seen = new Map();
    for (const event of first.data.events) {
      const due = Number(event?.timesort || event?.timestart || 0) * 1000;
      if (!due || !event?.id) continue;
      const course = courseOf(event.course?.fullname);
      const name = String(event.activityname || event.name || "").trim() || "Activity";
      const key = `${name}|${course.code || course.title}|${due}`;
      if (seen.has(key)) {
        seen.get(key).copies += 1;
        continue;
      }
      seen.set(key, {
        id: Number(event.id),
        name,
        kind: KINDS[event.modulename] || (event.modulename ? String(event.modulename) : ""),
        verb: event.eventtype === "close" ? "closes" : event.eventtype === "due" ? "due" : event.eventtype === "open" ? "opens" : "",
        due,
        code: course.code,
        course: course.title,
        url: safeUrl(event.action?.url) || safeUrl(event.url) || safeUrl(event.viewurl) || `${ORIGIN}/my/`,
        action: String(event.action?.name || ""),
        overdue: Boolean(event.overdue),
        copies: 1,
      });
    }
    return [...seen.values()].sort((left, right) => left.due - right.due || left.name.localeCompare(right.name));
  }

  // Campus days, so "Today" and "Tomorrow" follow Mohali's clock.
  const campusKey = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ms));
  const dayGap = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

  // Overdue, Today, Tomorrow, This week (the next 7 days), Later.
  function group(events, now = Date.now()) {
    const today = campusKey(now);
    const groups = [
      { id: "overdue", label: "Overdue", items: [] },
      { id: "today", label: "Today", items: [] },
      { id: "tomorrow", label: "Tomorrow", items: [] },
      { id: "week", label: "This week", items: [] },
      { id: "later", label: "Later", items: [] },
    ];
    for (const event of events || []) {
      const gap = dayGap(today, campusKey(event.due));
      const id = event.due < now ? "overdue" : gap <= 0 ? "today" : gap === 1 ? "tomorrow" : gap <= 7 ? "week" : "later";
      groups.find((entry) => entry.id === id).items.push(event);
    }
    return groups.filter((entry) => entry.items.length);
  }

  // "in 3 h", "in 2 days", "2 days ago".
  function relative(due, now = Date.now()) {
    const minutes = Math.round((due - now) / 60000);
    const past = minutes < 0;
    const size = Math.abs(minutes);
    const text = size < 60 ? `${Math.max(1, size)} min` : size < 48 * 60 ? `${Math.round(size / 60)} h` : `${Math.round(size / 1440)} days`;
    return past ? `${text} ago` : `in ${text}`;
  }

  api.ORIGIN = ORIGIN;
  api.SERVICE = SERVICE;
  api.sesskeyOf = sesskeyOf;
  api.serviceUrl = serviceUrl;
  api.serviceBody = serviceBody;
  api.courseOf = courseOf;
  api.normalize = normalize;
  api.group = group;
  api.relative = relative;
})(globalThis);
