// An invented student, so the app can be tried without CUIMS. The sample's
// clock starts at Wednesday 20 January 2027, 11:05 on campus, and ticks.

(function (root) {
  const api = root.CuimsPhone || (root.CuimsPhone = {});
  const START = Date.UTC(2027, 0, 20, 5, 35);
  const SUBJECTS = [
    ["24CST-351", "Operating Systems", 21, 21, { vdl: 1 }],
    ["24CST-352", "Computer Networks", 19, 20, { vdl: 3 }],
    ["24CSH-353", "Machine Learning", 16, 17, { vdl: 1 }],
    ["24CSH-354", "Full Stack Development", 21, 22, {}],
    ["24CSP-355", "Competitive Coding", 13, 14, { ml: 2 }],
    ["24SMT-356", "Probability and Statistics", 11, 15, { vdl: 2 }],
    ["24TDP-357", "Soft Skills", 8, 8, {}],
  ];
  // Weekday, period, subject, kind, room. Periods run 40 minutes from 9:40.
  const WEEK = [
    [0, 0, 0, "L", "B2-304"], [0, 1, 1, "L", "B2-304"], [0, 3, 3, "P", "B1-512"], [0, 4, 3, "P", "B1-512"], [0, 6, 5, "L", "B2-210"],
    [1, 1, 2, "L", "B3-107"], [1, 2, 0, "L", "B2-304"], [1, 4, 6, "P", "D1-201"], [1, 5, 6, "P", "D1-201"], [1, 7, 1, "L", "B2-304"],
    [2, 0, 4, "P", "B1-409"], [2, 1, 1, "L", "B2-304"], [2, 2, 0, "L", "B2-304"], [2, 5, 2, "L", "B3-107"], [2, 6, 5, "L", "B2-210"], [2, 8, 3, "P", "B1-512"], [2, 9, 3, "P", "B1-512"],
    [3, 0, 5, "T", "B2-210"], [3, 1, 2, "P", "B1-405"], [3, 2, 2, "P", "B1-405"], [3, 5, 0, "L", "B2-304"], [3, 6, 1, "L", "B2-304"],
    [4, 0, 1, "P", "B1-411"], [4, 1, 1, "P", "B1-411"], [4, 3, 0, "T", "B2-304"], [4, 4, 5, "L", "B2-210"], [4, 6, 4, "P", "B1-409"],
  ];

  function demo() {
    const day = "2027-01-20";
    const at = (iso) => Date.parse(`${iso}:00+05:30`);
    const subjects = SUBJECTS.map(([code, title, attended, delivered, leave]) => ({ code, title, attended, delivered, leave, marks: [] }));
    subjects[4].marks.push({ date: day, time: "09:40 - 10:20 AM", present: true });
    subjects[1].marks.push({ date: day, time: "10:20 - 11:00 AM", present: true });
    const exam = (index, date, time) => ({ type: "MST-1", code: SUBJECTS[index][0], day: date, time });
    return {
      snapshot: {
        fetchedAt: new Date(START - 6 * 60_000).toISOString(),
        marksDay: day,
        subjects,
        slots: WEEK.map(([weekday, period, index, kind, room]) => ({ weekday: api.WEEKDAYS[weekday], start: 580 + period * 40, end: 620 + period * 40, shortCode: SUBJECTS[index][0], title: SUBJECTS[index][1], kind, room })),
        exams: [exam(1, "2027-02-08", "09:30 AM - 10:30 AM"), exam(0, "2027-02-09", "09:30 AM - 10:30 AM"), exam(5, "2027-02-10", "01:30 PM - 02:30 PM"), exam(2, "2027-02-11", "09:30 AM - 10:30 AM"), exam(3, "2027-02-12", "11:30 AM - 12:30 PM")],
        leaves: { v: root.CuimsAttendance.LEAVES_VERSION, pending: { "24SMT356": { vdl: 1 } } },
      },
      goal: "standard",
      calendar: "cu",
      theme: "clear",
      deadlines: [
        { name: "Worksheet 2: Process scheduling", kind: "Assignment", course: "Operating Systems", due: at("2027-01-20T23:59") },
        { name: "Quiz 1", kind: "Quiz", course: "Machine Learning", due: at("2027-01-22T17:00") },
        { name: "Mini project proposal", kind: "Assignment", course: "Full Stack Development", due: at("2027-01-27T23:59") },
      ],
      gpa: { cgpa: 7.92, sgpa: 8.1, sem: 5 },
    };
  }

  api.demo = demo;
  api.DEMO_START = START;
})(globalThis);
