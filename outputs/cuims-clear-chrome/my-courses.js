// CUIMS's My Courses and Lecture Plan page, and the credits the GPA
// calculator needs.
//
// The page lists this semester's courses (code, name, section, type), and
// each one's lecture plan is a PDF behind a postback. The plan is the only
// place CUIMS states a course's credits (and its L-T-P split and assessment
// model). On this page:
// - the course list goes to the extension as soon as the page shows it
//   (no request);
// - a card offers to read the plans for the calculator: the same postback
//   the page's own Download PDF makes, one course at a time, eight seconds
//   apart, only the courses not read yet, stopping at the first answer that
//   is not a PDF. lecture-plan.js reads each one on the device; only the
//   course's credits, L-T-P, types and assessment model are kept.
// Nothing is saved on CUIMS and no file is downloaded.

(function (root) {
  if (!/^\/frmMyCourse\.aspx$/i.test(location.pathname)) return;
  try {
    if (window.top !== window) return;
  } catch {
    return;
  }
  const Plan = root.CuimsLecturePlan;
  const TABLE = "ContentPlaceHolder1_gvMyCourses";
  const GAP_MS = 8_000;
  const key = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  let saved = null;
  const state = { running: false, done: 0, total: 0, message: "", tone: "" };

  const $ = (id) => document.getElementById(id);
  function el(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  // The courses as the page lists them, and each one's postback target.
  function rows() {
    const out = [];
    for (let i = 0; i < 40; i += 1) {
      const code = $(`${TABLE}_lblCourseCode_${i}`)?.textContent.trim();
      if (!code) break;
      const link = $(`${TABLE}_btnDownloadLP_${i}`);
      const target = (link?.getAttribute("href") || "").match(/__doPostBack\('([^']+)'/)?.[1] || "";
      out.push({
        index: i,
        code,
        title: $(`${TABLE}_lblCourseName_${i}`)?.textContent.trim() || "",
        section: $(`${TABLE}_lblSection_${i}`)?.textContent.trim() || "",
        type: $(`${TABLE}_lblType_${i}`)?.textContent.trim() || "",
        target,
        hasPlan: Boolean(target),
      });
    }
    return out;
  }

  const planOf = (code) => saved?.courses?.[key(code)]?.plan || null;
  // Read by this version of the reader: an older one misread some plans'
  // assessment tables, so those are offered again (their credits stand).
  const current = (code) => Number(planOf(code)?.reader || 0) >= (Plan.READER || 0);

  function send(message) {
    try {
      chrome.runtime.sendMessage(message);
    } catch {}
  }

  // The same form post the row's Download PDF link makes.
  async function fetchPlan(target) {
    const form = document.forms[0];
    const body = new URLSearchParams(new FormData(form));
    body.set("__EVENTTARGET", target);
    body.set("__EVENTARGUMENT", "");
    const response = await fetch(new URL(form.getAttribute("action") || location.pathname, location.href).href, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    try {
      chrome.storage.local.set({ tabPageAt: Date.now() });
    } catch {}
    const type = response.headers.get("content-type") || "";
    if (!response.ok || !/pdf/i.test(type)) {
      const html = /html/i.test(type) ? await response.text() : "";
      // CUIMS's refusal is a page with an empty menu: the background holds
      // its own pages too.
      const menu = html.match(/<ul\b[^>]*\bid\s*=\s*["']menu-content["'][^>]*>([\s\S]*?)<\/ul>/i);
      if (menu && !/<a\b/i.test(menu[1])) {
        try {
          chrome.storage.local.set({ tabLimitedAt: Date.now() });
        } catch {}
      }
      throw new Error("not-pdf");
    }
    return new Uint8Array(await response.arrayBuffer());
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function readPlans() {
    if (state.running) return;
    const todo = rows().filter((row) => row.target && !current(row.code));
    if (!todo.length) return;
    Object.assign(state, { running: true, done: 0, total: todo.length, message: "", tone: "" });
    render();
    const unread = [];
    for (const [index, row] of todo.entries()) {
      if (index) await wait(GAP_MS);
      state.message = `Reading ${row.title || row.code}…`;
      render();
      let bytes;
      try {
        bytes = await fetchPlan(row.target);
      } catch {
        Object.assign(state, { running: false, tone: "bad", message: "CUIMS didn't send that lecture plan, so CUIMS Clear stopped. It may be limiting pages for a while: try again in 15 minutes." });
        render();
        return;
      }
      // A PDF came but did not read as a plan: not CUIMS limiting pages, so
      // carry on with the rest and say which ones.
      let plan = null;
      try {
        plan = await Plan.readPlan(bytes);
      } catch {}
      if (plan && (!plan.code || key(plan.code) === key(row.code))) {
        send({ type: "cuims-clear:course-plan", code: row.code, plan });
        saved = { ...(saved || {}), courses: { ...(saved?.courses || {}), [key(row.code)]: { ...(saved?.courses?.[key(row.code)] || {}), plan } } };
      } else unread.push(row.title || row.code);
      state.done += 1;
    }
    Object.assign(state, unread.length
      ? { running: false, tone: "bad", message: `CUIMS sent every plan, but CUIMS Clear couldn't read ${unread.length === todo.length ? "them" : unread.join(", ")}. Type ${unread.length === 1 ? "its" : "their"} credits in the calculator.` }
      : { running: false, tone: "good", message: "Done. The GPA calculator in the extension's Marks tab now has these credits." });
    render();
  }

  // Each row gets its credits once read.
  function markRows(list) {
    for (const row of list) {
      const cell = $(`${TABLE}_lblType_${row.index}`)?.closest("td");
      if (!cell) continue;
      const plan = planOf(row.code);
      let chip = cell.querySelector(".cc-mc-credit");
      if (!plan) {
        chip?.remove();
        continue;
      }
      if (!chip) {
        chip = el("span", "cc-mc-credit");
        chip.dataset.ccOwn = "";
        cell.append(chip);
      }
      const ltp = plan.ltp ? ` · L${plan.ltp.lecture} T${plan.ltp.tutorial} P${plan.ltp.practical}` : "";
      chip.textContent = `${plan.credit} ${plan.credit === 1 ? "credit" : "credits"}${ltp}`;
    }
  }

  function render() {
    const table = $(TABLE);
    if (!table) {
      document.querySelector(".cc-mc")?.remove();
      return;
    }
    const list = rows();
    markRows(list);
    const withPlan = list.filter((row) => row.target);
    const read = withPlan.filter((row) => current(row.code)).length;
    const missing = withPlan.length - read;

    const card = el("section", "cc-dl cc-mc");
    card.dataset.ccOwn = "";
    card.setAttribute("aria-label", "Credits for the GPA calculator");
    const head = el("div", "cc-dl-head");
    const titles = el("div");
    titles.append(
      el("h2", "cc-dl-title", "Credits for the GPA calculator"),
      el("p", "cc-dl-lede", "Each course's credits are in its lecture plan. CUIMS Clear can read them for the extension's GPA calculator: the same Download PDF as below, one course every eight seconds, read on your device. It keeps the credits, the L-T-P split and the assessment model, nothing else."),
    );
    head.append(titles);
    card.append(head);
    const summary = el("p", "cc-dl-none", withPlan.length ? `${read} of ${withPlan.length} lecture plans read${list.length > withPlan.length ? `; ${list.length - withPlan.length} ${list.length - withPlan.length === 1 ? "course has" : "courses have"} no plan, so type its credits in the calculator` : ""}.` : "No lecture plans on this page.");
    card.append(summary);

    const foot = el("div", "cc-dl-foot");
    const action = el("button", "cc-dl-go", state.running ? `Reading ${Math.min(state.done + 1, state.total)} of ${state.total}…` : missing ? `Read ${missing} lecture ${missing === 1 ? "plan" : "plans"}` : "All read");
    action.type = "button";
    action.disabled = state.running || !missing;
    action.addEventListener("click", readPlans);
    const status = el("p", "cc-dl-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = state.message;
    if (state.tone) status.dataset.tone = state.tone;
    foot.append(action, status);
    card.append(foot);

    const old = document.querySelector(".cc-mc");
    const anchor = table.closest("div") || table;
    if (old) old.replaceWith(card);
    else anchor.before(card);
  }

  function start() {
    const list = rows();
    if (!list.length) return;
    send({ type: "cuims-clear:courses-page", rows: list.map(({ code, title, section, type, hasPlan }) => ({ code, title, section, type, hasPlan })) });
    chrome.storage.local.get({ attendanceCourseInfo: null }, (values) => {
      saved = values.attendanceCourseInfo;
      render();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes.attendanceCourseInfo || state.running) return;
      saved = changes.attendanceCourseInfo.newValue || null;
      render();
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})(globalThis);
