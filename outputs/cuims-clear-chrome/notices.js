// A CUIMS page the extension could no longer recognise (attendance-daemon.js
// cuimsPageShapes): said at the top of the popup until CUIMS serves it in a
// shape the parsers know again, with its skeleton (ids only) to copy into a
// report. Loads after popup.js.

(function (root) {
  const api = root.CuimsNotices || (root.CuimsNotices = {});
  // What each page feeds, so the note says what may be out of date.
  const EFFECT = {
    timetable: "Today's classes and the Forecast use the last timetable read.",
    dl: "Pending duty leave may be out of date.",
    ml: "Pending medical leave may be out of date.",
    datesheet: "The Forecast may miss a test week.",
    marks: "The Marks tab shows the last marks read.",
    result: "Grades shown are from the last read.",
  };
  const NAMES = { timetable: "My Time Table", dl: "Duty Leave", ml: "Medical Leave", datesheet: "Date Sheet", marks: "Marks View", result: "Result" };

  // Pages whose last answer was unrecognised, newest first.
  function brokenPages(shapes) {
    return Object.entries(shapes && typeof shapes === "object" ? shapes : {})
      .filter(([kind, entry]) => NAMES[kind] && Number(entry?.badAt || 0) > Number(entry?.okAt || 0))
      .map(([kind, entry]) => ({ kind, name: NAMES[kind], badAt: Number(entry.badAt) }))
      .sort((left, right) => right.badAt - left.badAt);
  }

  function shapeNotice(shapes) {
    const broken = brokenPages(shapes);
    if (!broken.length) return null;
    const names = broken.map((page) => page.name);
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    const effects = broken.map((page) => EFFECT[page.kind]).filter(Boolean).slice(0, 2).join(" ");
    return { kinds: broken.map((page) => page.kind), text: `CUIMS changed its ${list} ${names.length === 1 ? "page" : "pages"}, so CUIMS Clear can't read ${names.length === 1 ? "it" : "them"} until an update. ${effects}` };
  }

  api.brokenPages = brokenPages;
  api.shapeNotice = shapeNotice;

  const banner = root.document?.querySelector?.("#shape-banner");
  if (!banner || !root.chrome?.storage) return;
  const note = banner.querySelector("#shape-note");
  const copy = banner.querySelector("#shape-copy");
  let shapes = {};
  let resetTimer = 0;

  function paint() {
    const notice = shapeNotice(shapes);
    banner.hidden = !notice;
    if (notice) note.textContent = notice.text;
  }

  function renderShapes(next) {
    shapes = next && typeof next === "object" ? next : {};
    paint();
  }

  function init(initialShapes) {
    renderShapes(initialShapes);
  }

  api.renderShapes = renderShapes;
  api.init = init;

  copy?.addEventListener("click", async () => {
    const broken = new Set(brokenPages(shapes).map((page) => page.kind));
    const report = {
      version: chrome.runtime.getManifest().version,
      browser: navigator.userAgent,
      copiedAt: new Date().toISOString(),
      pages: root.shapeReport ? root.shapeReport(Object.fromEntries(Object.entries(shapes).filter(([kind]) => broken.has(kind)))) : {},
    };
    const copied = root.copyText ? await root.copyText(JSON.stringify(report, null, 1)) : false;
    copy.textContent = copied ? "Copied" : "Could not copy";
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => (copy.textContent = "Copy details"), 2500);
  });

  if (api.initialShapes !== undefined) {
    renderShapes(api.initialShapes);
  } else if (!api.managed) {
    chrome.storage.local.get({ cuimsPageShapes: {} }, (stored) => {
      renderShapes(stored.cuimsPageShapes);
    });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.cuimsPageShapes) return;
    renderShapes(changes.cuimsPageShapes.newValue);
  });
})(globalThis);
