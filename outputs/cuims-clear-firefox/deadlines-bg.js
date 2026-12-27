// Reads the student's LMS deadlines (deadlines-model.js) into lmsDeadlines.
// Two ways, neither on a timer:
// - The popup's Due tab asks: one LMS page for the session key, then one
//   call to Moodle's calendar service. At most every two minutes. A signed-
//   out LMS is said, never signed into from here (Open LMS does that,
//   through CUIMS's own SSO).
// - An LMS tab the student has open hands over its session key: the service
//   call alone, at most every half hour.
// Never touches CUIMS. Nothing here may throw while loading.

(function (root) {
  const D = root.CuimsDeadlines;
  if (!D || !root.chrome?.runtime?.onMessage) return;
  const MANUAL_GAP_MS = 2 * 60_000;
  const TAB_GAP_MS = 30 * 60_000;
  let running = null;

  const load = () => chrome.storage.local.get({ lmsDeadlines: null }).then(({ lmsDeadlines }) => lmsDeadlines || {});

  async function save(patch) {
    const next = { ...(await load()), ...patch };
    await chrome.storage.local.set({ lmsDeadlines: next });
    return next;
  }

  function signedOutPage(url, html) {
    try {
      if (/^\/login\//.test(new URL(url).pathname)) return true;
    } catch {}
    return /<form[^>]+id="login"|id="loginbtn"/i.test(String(html || ""));
  }

  async function callService(sesskey, fetchImpl = fetch) {
    const response = await fetchImpl(D.serviceUrl(sesskey), { method: "POST", credentials: "include", cache: "no-store", headers: { "content-type": "application/json" }, body: D.serviceBody(Date.now()) });
    if (!response.ok) throw Object.assign(new Error(`LMS answered ${response.status}`), { state: "error" });
    const payload = await response.json().catch(() => null);
    const events = D.normalize(payload);
    if (events) return events;
    const code = String(payload?.[0]?.exception?.errorcode || payload?.errorcode || "");
    throw Object.assign(new Error(code || "LMS answered without deadlines"), { state: /sesskey|login|session/i.test(code) ? "signed-out" : "error" });
  }

  async function read({ sesskey = "", gap = MANUAL_GAP_MS, fetchImpl = fetch } = {}) {
    const saved = await load();
    const last = Math.max(Number(saved.triedAt || 0), sesskey ? Number(saved.savedAt || 0) : 0);
    if (Date.now() - last < gap) return { ...saved, recent: true };
    await save({ triedAt: Date.now(), working: true });
    try {
      let key = sesskey;
      if (!key) {
        const page = await fetchImpl(`${D.ORIGIN}/my/`, { credentials: "include", cache: "no-store", redirect: "follow" });
        const html = await page.text();
        if (signedOutPage(page.url, html)) return save({ state: "signed-out", working: false, error: "" });
        key = D.sesskeyOf(html);
        if (!key) return save({ state: "error", working: false, error: "The LMS page had no session key." });
      }
      const events = await callService(key, fetchImpl);
      return save({ state: "ok", events, savedAt: Date.now(), working: false, error: "" });
    } catch (error) {
      // A failed connection has no detail worth showing; an LMS answer does.
      return save({ state: error.state || "error", working: false, error: error.state ? String(error.message || "").slice(0, 120) : "" });
    }
  }

  function once(task) {
    if (!running) running = task().finally(() => (running = null));
    return running;
  }

  const fromExtensionPage = (sender) => sender?.id === chrome.runtime.id && String(sender.url || "").startsWith(chrome.runtime.getURL(""));
  const fromLmsTab = (sender) => /^https:\/\/lms\.cuchd\.in\//i.test(String(sender?.url || sender?.tab?.url || "")) && (!sender?.id || sender.id === chrome.runtime.id);

  // A background stopped mid-read left `working` behind.
  const settled = load().then((saved) => (saved.working ? save({ working: false }) : null)).catch(() => {});

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "cuims-clear:deadlines-refresh" && fromExtensionPage(sender)) {
      const work = () => settled.then(() => once(() => read()));
      (root.cuimsKeepAwake ? root.cuimsKeepAwake(work) : work()).then(sendResponse).catch((error) => sendResponse({ state: "error", error: String(error?.message || error) }));
      return true;
    }
    if (message?.type === "cuims-clear:lms-sesskey" && fromLmsTab(sender) && /^[A-Za-z0-9]{6,}$/.test(String(message.sesskey || ""))) {
      const work = () => settled.then(() => once(() => read({ sesskey: String(message.sesskey), gap: TAB_GAP_MS })));
      (root.cuimsKeepAwake ? root.cuimsKeepAwake(work) : work()).catch(() => {});
    }
  });

  root.CuimsDeadlinesBg = { read, callService, signedOutPage };
})(globalThis);
