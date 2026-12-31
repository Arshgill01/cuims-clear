// State, storage and events. The screens are view.js, the day is
// day-model.js, and everything about attendance is the extension's own models.

(async function () {
  const P = globalThis.CuimsPhone;
  const T = globalThis.CuimsThemes;
  const KEY = "cuims-clear-phone";
  // How far a class is pulled before letting go skips it, past the first few
  // pixels that tell a swipe from a scroll.
  const SWIPE = 76;
  const SLACK = 8;
  const $view = document.getElementById("view");
  const $tabs = document.getElementById("tabs");
  const $top = document.getElementById("top");
  const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  // Android installs from the manifest. An iPhone is not shown one, so its
  // Home Screen icon opens the address as it stands, code and all.
  if (!isApple) document.head.append(Object.assign(document.createElement("link"), { rel: "manifest", href: "manifest.webmanifest" }));

  let saved = {};
  let data = null;
  let from = "";
  const opened = Date.now();
  const ui = { tab: "today", day: "", note: "", qr: "" };

  // The sample's clock starts when the page opens.
  const now = () => new Date(saved.sample ? P.DEMO_START + (Date.now() - opened) : Date.now());

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {
      return {};
    }
  }
  function keep(patch) {
    Object.assign(saved, patch);
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {}
  }

  const linkFor = () => `${location.origin}${location.pathname}#c=${saved.code}${saved.sample ? "&sample" : ""}`;

  // A new code replaces an older one; the plan and the theme picked here stay.
  async function take(code, { sample = false, source = "", older = true } = {}) {
    const fresh = await P.decode(code);
    if (!older && data && fresh.snapshot.fetchedAt <= data.snapshot.fetchedAt) return;
    data = fresh;
    from = source;
    keep({ code: P.codeIn(code), sample, goal: saved.goal || fresh.goal, theme: saved.theme || fresh.theme, plan: saved.plan || [] });
    ui.day = "";
    // An iPhone gives a Home Screen app its own storage. The address is what
    // it keeps, so the code stays in it there and nowhere else.
    history.replaceState(null, "", isApple ? linkFor() : location.pathname);
  }

  function paint() {
    const id = T.valid(saved.theme);
    T.applyToPopup(document.documentElement, id);
    document.querySelector('meta[name="theme-color"]').content = T.tokens(id).canvas;
  }

  function age() {
    const minutes = Math.max(0, Math.round((now() - Date.parse(data.snapshot.fetchedAt)) / 60_000));
    const text = minutes < 60 ? `${minutes} min ago` : minutes < 2880 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`;
    return { text: `${saved.sample ? "Sample · " : ""}read ${text}`, old: minutes > 2880 };
  }

  const checks = () => [
    ["Opened from", installed ? "Home Screen" : "browser"],
    ["Data came from", from],
    ["Works offline", navigator.serviceWorker?.controller ? "yes" : isSecureContext ? "after the next open" : "no, needs https"],
  ];

  function render() {
    document.body.classList.toggle("empty", !data);
    if (!data) {
      $view.innerHTML = P.views.welcome({ ...ui, installed: isApple && installed });
      return;
    }
    const read = age();
    $top.innerHTML = `<b>${{ today: "Today", attendance: "Attendance", ahead: "Ahead", you: "You" }[ui.tab]}</b><span class="${read.old ? "old" : ""}">${read.text}</span>`;
    for (const tab of $tabs.children) tab.setAttribute("aria-current", tab.dataset.tab === ui.tab ? "page" : "false");
    $view.dataset.tab = ui.tab;
    $view.innerHTML =
      ui.tab === "today" ? P.views.today({ ...P.buildDay(data, now(), { day: ui.day, plan: saved.plan, goal: saved.goal }), learned: saved.learned })
      : ui.tab === "attendance" ? P.views.attendance(data, now(), saved.goal)
      : ui.tab === "ahead" ? P.views.ahead(data, now())
      : P.views.you(data, { ...ui, theme: T.valid(saved.theme), checks: checks(), homeScreen: isApple && !installed });
  }

  // Redrawing replaces the buttons, so the one in use gets its focus back.
  function redraw(selector) {
    const scrolled = $view.querySelector(".strip")?.scrollLeft;
    render();
    if (scrolled) $view.querySelector(".strip").scrollLeft = scrolled;
    if (selector) $view.querySelector(selector)?.focus({ preventScroll: true });
  }

  // `pull` is how far a swipe had taken the class: the redrawn one starts
  // from there and glides home.
  function toggle(keys, pull) {
    const list = keys.split(",");
    const plan = new Set(saved.plan);
    const on = list.every((key) => plan.has(key));
    for (const key of list) on ? plan.delete(key) : plan.add(key);
    keep({ plan: [...plan], learned: true });
    const same = `[data-skip="${CSS.escape(keys)}"]`;
    redraw(same);
    const block = $view.querySelector(same);
    if (block && pull) {
      hold(block, pull);
      block.getBoundingClientRect();
      letGo(block);
    } else if (block && !on) block.classList.add("cutting");
    navigator.vibrate?.(8);
  }

  // ---- swiping a class away ----

  let drag = null;
  let swiped = false;
  function hold(block, { dx, cut }) {
    block.classList.add("dragging");
    block.style.setProperty("--dx", `${dx}px`);
    block.style.setProperty("--cut", cut);
  }
  function letGo(block) {
    block.classList.remove("dragging");
    block.style.removeProperty("--dx");
    block.style.removeProperty("--cut");
  }
  $view.addEventListener("pointerdown", (event) => {
    const block = event.target.closest("[data-skip]");
    swiped = false;
    drag = block && event.isPrimary ? { block, x: event.clientX, by: 0, pull: null } : null;
  });
  $view.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    if (!drag.pull && Math.abs(dx) < SLACK) return;
    drag.by = Math.max(0, Math.abs(dx) - SLACK);
    const done = Math.min(1, drag.by / SWIPE);
    // Follows the finger at first, then holds back.
    drag.pull = { dx: Math.sign(dx) * 40 * Math.tanh(drag.by / 80), cut: drag.block.getAttribute("aria-pressed") === "true" ? 1 - done : done };
    hold(drag.block, drag.pull);
  });
  const release = (event) => {
    if (!drag) return;
    const { block, by, pull } = drag;
    drag = null;
    if (!pull) return;
    swiped = true;
    if (event.type === "pointerup" && by >= SWIPE) toggle(block.dataset.skip, pull);
    else letGo(block);
  };
  $view.addEventListener("pointerup", release);
  $view.addEventListener("pointercancel", release);

  // The clipboard API needs https; the older way covers a plain address.
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const field = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
      field.style.cssText = "position:fixed;top:0;opacity:0";
      document.body.append(field);
      field.select();
      const done = document.execCommand("copy");
      field.remove();
      return done;
    }
  }

  // ---- taps ----

  $tabs.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-tab]")?.dataset.tab;
    if (!tab) return;
    Object.assign(ui, { tab, note: "", qr: "" });
    render();
    scrollTo(0, 0);
  });

  $view.addEventListener("click", async (event) => {
    const hit = event.target.closest("button");
    if (!hit) return;
    const { skip, day, goal, themeId } = hit.dataset;
    if (skip) {
      // The click a finger makes after a swipe is not a tap; a key's (detail 0) is.
      if (!swiped || event.detail === 0) toggle(skip);
    } else if (day) {
      ui.day = day;
      redraw(`[data-day="${day}"]`);
    } else if (goal) {
      keep({ goal });
      redraw(`[data-goal="${goal}"]`);
    } else if (themeId) {
      keep({ theme: themeId });
      paint();
      redraw(`[data-theme-id="${themeId}"]`);
    } else if ("clearPlan" in hit.dataset) {
      keep({ plan: [] });
      render();
    } else if ("showQr" in hit.dataset) {
      ui.qr = ui.qr ? "" : P.qrSvg(linkFor(), "Code for another phone");
      redraw("[data-show-qr]");
    } else if ("copy" in hit.dataset) {
      hit.textContent = (await copy(linkFor())) ? "Copied" : "Couldn’t copy. Try again";
    } else if ("sample" in hit.dataset) {
      await take(await P.encode(P.demo()), { sample: true, source: "the sample" });
      paint();
      render();
    } else if ("forget" in hit.dataset) {
      // Two presses: the first asks.
      if (hit.dataset.forget !== "sure") {
        hit.dataset.forget = "sure";
        hit.textContent = "Press again to delete it";
        return;
      }
      localStorage.removeItem(KEY);
      saved = {};
      data = null;
      Object.assign(ui, { tab: "today", day: "", note: "", qr: "" });
      history.replaceState(null, "", location.pathname);
      paint();
      render();
    }
  });

  $view.addEventListener("submit", async (event) => {
    event.preventDefault();
    const value = new FormData(event.target).get("code");
    try {
      await take(value, { sample: /&sample$/.test(String(value).trim()), source: "a pasted code" });
      Object.assign(ui, { note: "", tab: "today" });
      paint();
    } catch {
      ui.note = "That isn’t a CUIMS Clear code. Copy the whole link and try again.";
    }
    render();
  });

  // ---- start ----

  async function takeFromAddress() {
    if (!P.codeIn(location.hash) || !location.hash.startsWith("#c=")) return;
    try {
      await take(location.hash, { sample: location.hash.endsWith("&sample"), source: "the link", older: false });
    } catch {
      ui.note = "That link is damaged. Get a new code from the extension.";
    }
  }

  saved = read();
  if (saved.code) {
    try {
      data = await P.decode(saved.code);
      from = "this phone";
    } catch {
      saved = {};
    }
  }
  await takeFromAddress();
  paint();
  render();
  addEventListener("hashchange", async () => {
    await takeFromAddress();
    paint();
    render();
  });
  // The countdown moves by itself, but never under a finger.
  setInterval(() => {
    if (data && ui.tab === "today" && !drag && !document.hidden) render();
  }, 30_000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !drag) render();
  });
  if (isSecureContext) navigator.serviceWorker?.register("sw.js").catch(() => {});
})();
