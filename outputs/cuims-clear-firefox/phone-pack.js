// What a phone gets from the extension, as one short code: attendance, the
// week with rooms, exams, deadlines, the goal and the theme. Never the UID,
// the password, a name, a teacher or a CUIMS token. No DOM: the extension
// writes the code, the phone reads it, and the tests run both.

(function (root) {
  const api = root.CuimsPhone || (root.CuimsPhone = {});
  const VERSION = 1;
  const MAX_CODE = 12_000;
  const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const LEAVES = ["vdl", "idl", "adl", "ml"];

  const toUrl = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fromUrl = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

  async function through(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }

  // Trailing zeroes and blanks are dropped: [3,0,0,0] -> [3].
  function trim(list) {
    const out = [...list];
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  }

  const counts = (leave) => trim(LEAVES.map((key) => Number(leave?.[key]) || 0));
  const leaveOf = (list) => Object.fromEntries(LEAVES.map((key, i) => [key, Number(list?.[i]) || 0]));

  function toRows({ snapshot, goal, calendar, theme, deadlines, gpa }) {
    const subjects = snapshot?.subjects || [];
    const pending = snapshot?.leaves?.pending || {};
    const indexOf = (item) => subjects.findIndex((subject) => root.CuimsAttendance.slotBelongsTo(item, subject));
    return [
      VERSION,
      Math.round(Date.parse(snapshot?.fetchedAt || 0) / 1000),
      goal || "standard",
      calendar || "",
      theme || "clear",
      snapshot?.marksDay || "",
      subjects.map((subject) => {
        const waiting = pending[root.CuimsAttendance.normCode(subject.code)] || {};
        const today = (subject.marks || []).filter((mark) => root.CuimsAttendance.parseDateKey(mark.date) === snapshot.marksDay);
        return trim([
          subject.code, subject.title, subject.attended, subject.delivered,
          counts(subject.leave),
          counts({ ...waiting, vdl: (waiting.vdl || 0) + (waiting.dl || 0) }),
          today.map((mark) => trim([mark.time, mark.present ? 1 : 0, mark.kind || ""])),
        ].map((value) => (Array.isArray(value) && !value.length ? 0 : value)));
      }),
      (snapshot?.slots || []).map((slot) => {
        const at = indexOf(slot);
        return trim([WEEKDAYS.indexOf(slot.weekday), slot.start, slot.end - slot.start, at < 0 ? [slot.shortCode, slot.title] : at, slot.kind || "L", slot.room || ""]);
      }),
      (snapshot?.exams || []).map((exam) => {
        const at = indexOf({ shortCode: exam.code, title: "" });
        return trim([exam.type, at < 0 ? exam.code : at, exam.day, exam.time || ""]);
      }),
      (deadlines || []).map((item) => [item.name, item.kind, item.course, Math.round(item.due / 1000)]),
      gpa ? [gpa.cgpa, gpa.sgpa || 0, gpa.sem || 0] : 0,
    ];
  }

  const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);
  const text = (value, max = 120) => (typeof value === "string" ? value.slice(0, max) : "");
  const whole = (value, max) => (Number.isInteger(value) && value >= 0 && value <= max ? value : 0);
  const dayKey = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "");

  // The code comes from a scan or a paste, so every value is checked.
  function fromRows(rows) {
    if (!Array.isArray(rows) || rows[0] !== VERSION || !Array.isArray(rows[6])) throw new Error("bad-code");
    const subjects = list(rows[6], 40).map((row) => {
      const [code, title, attended, delivered, leave, , marks] = list(row, 7);
      const held = whole(delivered, 2000);
      return {
        code: text(code, 20), title: text(title) || text(code, 20) || "Subject",
        attended: Math.min(whole(attended, 2000), held), delivered: held, leave: leaveOf(leave),
        marks: list(marks, 12).map(([time, present, kind]) => ({ date: dayKey(rows[5]), time: text(time, 24), present: present === 1, kind: text(kind, 4) })),
      };
    });
    const pending = {};
    list(rows[6], 40).forEach((row, i) => {
      if (Array.isArray(row?.[5])) pending[root.CuimsAttendance.normCode(subjects[i].code)] = leaveOf(row[5]);
    });
    const slots = list(rows[7], 120).map((row) => {
      const [weekday, start, length, subject, kind, room] = list(row, 6);
      const known = Array.isArray(subject) ? { code: text(subject[0], 20), title: text(subject[1]) } : subjects[whole(subject, 40)];
      return { weekday: WEEKDAYS[whole(weekday, 6)], start: whole(start, 1439), end: Math.min(1439, whole(start, 1439) + whole(length, 720)), shortCode: known?.code || "", title: known?.title || "", kind: text(kind, 2) || "L", room: text(room, 40) };
    });
    const exams = list(rows[8], 60).map((row) => {
      const [type, subject, day, time] = list(row, 4);
      return { type: text(type, 24), code: typeof subject === "string" ? text(subject, 20) : subjects[whole(subject, 40)]?.code || "", day: dayKey(day), time: text(time, 40) };
    }).filter((exam) => exam.day);
    const fetchedAt = whole(rows[1], 4_102_444_800);
    return {
      snapshot: {
        fetchedAt: new Date(fetchedAt * 1000).toISOString(),
        marksDay: dayKey(rows[5]),
        subjects, slots, exams,
        leaves: { v: root.CuimsAttendance.LEAVES_VERSION, pending },
      },
      goal: rows[2] === "strict" ? "strict" : "standard",
      calendar: text(rows[3], 8),
      theme: text(rows[4], 40),
      deadlines: list(rows[9], 80).map((row) => ({ name: text(row?.[0]) || "Activity", kind: text(row?.[1], 30), course: text(row?.[2]), due: whole(row?.[3], 4_102_444_800) * 1000 })).filter((item) => item.due),
      gpa: Array.isArray(rows[10]) && rows[10][0] > 0 && rows[10][0] <= 10 ? { cgpa: Number(rows[10][0]), sgpa: Number(rows[10][1]) || 0, sem: whole(rows[10][2], 12) } : null,
    };
  }

  async function encode(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(toRows(data)));
    return toUrl(await through(bytes, new CompressionStream("deflate-raw")));
  }

  // A link with the code in it, or the bare code.
  function codeIn(value) {
    const raw = String(value || "").trim();
    const code = raw.match(/#c=([\w-]+)/)?.[1] || raw;
    return /^[\w-]{20,}$/.test(code) && code.length <= MAX_CODE ? code : "";
  }

  async function decode(value) {
    const code = codeIn(value);
    if (!code) throw new Error("bad-code");
    let rows;
    try {
      rows = JSON.parse(new TextDecoder().decode(await through(fromUrl(code), new DecompressionStream("deflate-raw"))));
    } catch {
      throw new Error("bad-code");
    }
    return fromRows(rows);
  }

  api.encode = encode;
  api.decode = decode;
  api.codeIn = codeIn;
  api.WEEKDAYS = WEEKDAYS;
})(globalThis);
