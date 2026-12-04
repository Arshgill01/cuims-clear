// The toolbar icon counts the subjects under the student's attendance goal,
// from the last read: no request, no timer. A newer version's "↑"
// (update-bg.js) wins while it is showing. Settings → Attendance → Toolbar
// badge turns it off. Nothing here may throw while loading: in Chrome's
// service worker one failing script stops every other one.

(function (root) {
  const api = root.CuimsBadge || (root.CuimsBadge = {});
  const COLOR = "#b3261e";

  // What the badge says for an analytics view (attendance-model.js): the
  // number of subjects under the goal, "!" when only the overall rule is
  // broken, nothing when all is well. `title` names them.
  function badgeFor(analytics) {
    if (!analytics?.subjects?.length) return { text: "", title: "CUIMS Clear" };
    const goal = analytics.goal;
    const low = analytics.subjects.filter((row) => row.recover > 0);
    const overallLow = Boolean(goal.overall) && analytics.overall.recover > 0;
    const pct = (ratio) => Math.round(ratio * 100);
    const parts = [];
    if (low.length) parts.push(`${low.length} ${low.length === 1 ? "subject" : "subjects"} under ${pct(goal.subject)}%: ${low.map((row) => row.title).join(", ")}`);
    if (overallLow) parts.push(`overall under ${pct(goal.overall)}%`);
    if (!parts.length) return { text: "", title: "CUIMS Clear: every subject on track" };
    return { text: low.length ? String(Math.min(low.length, 99)) : "!", title: `CUIMS Clear: ${parts.join("; ")}` };
  }

  api.badgeFor = badgeFor;

  const action = root.chrome?.action || root.chrome?.browserAction;
  if (!action?.setBadgeText || !root.chrome?.storage?.local) return;
  const KEYS = { attendanceSnapshot: null, attendanceGoal: "standard", academicCalendar: "auto", uid: "", badgeUnderGoal: true, updateInfo: null };

  async function repaint() {
    try {
      const stored = await chrome.storage.local.get(KEYS);
      const U = root.CuimsUpdate;
      if (U && U.available(U.normalize(stored.updateInfo), chrome.runtime.getManifest().version)) return;
      const A = root.CuimsAttendance;
      const on = stored.badgeUnderGoal !== false && stored.attendanceSnapshot?.subjects?.length && A?.buildAnalytics;
      const calendar = A?.calendarFor?.(stored.academicCalendar, stored.uid) || "cu";
      const badge = on ? badgeFor(A.buildAnalytics(stored.attendanceSnapshot, new Date(), { goal: stored.attendanceGoal, calendar })) : { text: "", title: "CUIMS Clear" };
      await action.setBadgeText({ text: badge.text });
      if (badge.text) {
        await action.setBadgeBackgroundColor?.({ color: COLOR });
        await action.setBadgeTextColor?.({ color: "#ffffff" });
      }
      await action.setTitle?.({ title: badge.title });
    } catch {}
  }

  api.repaint = repaint;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && Object.keys(KEYS).some((key) => key in changes)) repaint();
  });
  // The badge does not outlive a browser restart.
  repaint();
})(globalThis);
