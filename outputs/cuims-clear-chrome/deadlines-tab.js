// On an LMS page the student opened, hands the session key to the
// background so the Due tab's deadlines stay current without a page load of
// its own (deadlines-bg.js decides whether a read is due).
(() => {
  if (window.top !== window || !globalThis.CuimsDeadlines) return;
  function share() {
    const logout = document.querySelector('a[href*="logout.php?sesskey="]')?.getAttribute("href") || "";
    const sesskey = CuimsDeadlines.sesskeyOf(logout) || CuimsDeadlines.sesskeyOf([...document.scripts].map((script) => script.textContent).join("\n"));
    if (!sesskey) return;
    try {
      chrome.runtime.sendMessage({ type: "cuims-clear:lms-sesskey", sesskey });
    } catch {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", share, { once: true });
  else share();
})();
