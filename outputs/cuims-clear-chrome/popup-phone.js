// Settings → Phone: the saved attendance, week, exams, deadlines and CGPA as
// a QR code for the phone app (phone-pack.js, phone-qr.js). No request: the
// code sits after the # of the app's address, which browsers never send.
// Loads before popup.js; its handlers use popup.js's helpers on a click.

const PHONE_APP = "https://arshgill01.github.io/cuims-clear/";
const phoneShow = document.querySelector("#phone-show");
const phoneCard = document.querySelector("#phone-card");
let phoneLink = "";

// What the popup shows, as phone-pack.js takes it. Past exams and deadlines
// are left out so the code stays easy to scan.
function phoneData(stored, { uid = "", result = null, today = "", now = Date.now() } = {}) {
  const snapshot = stored.attendanceSnapshot;
  if (!snapshot?.subjects?.length) return null;
  const latest = result ? globalThis.CuimsMarks?.latestSemester?.(result) : null;
  return {
    snapshot: { ...snapshot, exams: (snapshot.exams || []).filter((exam) => exam.day >= today) },
    goal: stored.attendanceGoal,
    calendar: CuimsAttendance.calendarFor(stored.academicCalendar, uid),
    theme: stored.theme,
    deadlines: (stored.lmsDeadlines?.events || []).filter((item) => item.due > now).slice(0, 20),
    gpa: latest?.cgpa > 0 ? { cgpa: latest.cgpa, sgpa: latest.sgpa, sem: latest.sem } : null,
  };
}

function hidePhone() {
  if (!phoneCard) return;
  phoneLink = "";
  phoneCard.hidden = true;
  phoneShow.textContent = "Show code";
  phoneShow.setAttribute("aria-expanded", "false");
  document.querySelector("#phone-qr").replaceChildren();
}

phoneShow?.addEventListener("click", async () => {
  if (phoneLink) return hidePhone();
  phoneShow.disabled = true;
  try {
    const stored = await chrome.storage.local.get({ attendanceSnapshot: null, attendanceGoal: "standard", academicCalendar: "auto", theme: "clear", lmsDeadlines: null });
    // A result the student has not opened yet stays out of it.
    const data = phoneData(stored, { uid: savedLogin.uid, result: unsealedSafeResult(), today: todayKey() });
    if (!data) return showStatus("Nothing to send yet. Open Attendance first.");
    const link = `${PHONE_APP}#c=${await CuimsPhone.encode(data)}`;
    document.querySelector("#phone-qr").innerHTML = CuimsPhone.qrSvg(link, "QR code for your phone");
    phoneLink = link;
    phoneCard.hidden = false;
    phoneShow.textContent = "Hide code";
    phoneShow.setAttribute("aria-expanded", "true");
    phoneShow.closest(".switch-row").scrollIntoView();
  } catch {
    showStatus("Couldn't make the code.");
  } finally {
    phoneShow.disabled = false;
  }
});

document.querySelector("#phone-copy")?.addEventListener("click", async () => {
  showStatus((await copyText(phoneLink)) ? "Link copied. It holds your attendance, so keep it to yourself." : "Couldn't copy the link.");
});

// Clear login, or another student signing in, takes the code away.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.attendanceSnapshot && !changes.attendanceSnapshot.newValue) hidePhone();
});
