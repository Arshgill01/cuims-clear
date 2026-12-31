// One-off: signs in with .env's login in a disposable Chrome profile and saves
// Result as it opens (Final) and its Session view: Result Type -> Session, the
// newest session, Regular, Show Result. Read-only: only the page's own view
// controls are used, at least eight seconds apart; a refusal stops it. Raw
// HTML holds personal data: keep OUT outside the repository and delete it.
//   OUT=/tmp/somewhere [ENV_FILE=.env] node work/e2e/capture-result-session.mjs
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launchBrowser } from "./browser-launch.mjs";

process.loadEnvFile(path.resolve(process.env.ENV_FILE || ".env"));
assert.ok(process.env.CUIMS_UID && process.env.CUIMS_PASSWORD, "CUIMS_UID and CUIMS_PASSWORD in .env");
const out = process.env.OUT;
assert.ok(out, "OUT=<dir outside the repo>");
mkdirSync(out, { recursive: true });
chmodSync(out, 0o700);
const temp = mkdtempSync(path.join(tmpdir(), "cc-capture-"));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const GAP = 8_000;
const save = (name, html) => {
  writeFileSync(path.join(out, name), html, { mode: 0o600 });
  console.log("saved", name, html.length);
  if (/Whoops|frmErrorPage/i.test(html) || !/menu-content/.test(html)) throw new Error(`stop: ${name} refused`);
};

const browser = await launchBrowser("chrome", { profileDir: path.join(temp, "profile") });
try {
  const id = await browser.installExtension(path.resolve("outputs/cuims-clear-chrome"));
  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.evaluate((uid, password) => new Promise((resolve) => chrome.storage.local.set({ uid, password, cuimsTidy: false, rateNudge: { done: true }, autoAdvanceUid: true, autoSolveCaptcha: true, autoSubmitLogin: true }, resolve)), process.env.CUIMS_UID, process.env.CUIMS_PASSWORD);
  await popup.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "cuims-clear:open-cuims", tabId: 0 }, resolve)));
  const target = await browser.waitForTarget((t) => /students\.cuchd\.in/.test(t.url()), { timeout: 30_000 });
  const tab = await target.page();
  await tab.waitForFunction(() => /studenthome\.aspx/i.test(location.pathname), { timeout: 90_000, polling: 500 });
  console.log("signed in");
  await popup.close();
  await wait(GAP);

  // Every control in the result form, without any result value.
  const controls = () => tab.evaluate(() => [...document.querySelectorAll("[id*='wucResult1'], [name*='wucResult1']")]
    .filter((node) => /^(SELECT|INPUT|BUTTON|A)$/.test(node.tagName))
    .map((node) => ({ tag: node.tagName, type: node.type, id: node.id, name: node.name, value: node.tagName === "SELECT" ? [...node.options].map((o) => `${o.selected ? "*" : ""}${o.value}=${o.textContent.trim()}`) : node.value, checked: node.checked, label: node.labels?.[0]?.textContent.trim(), onchange: node.getAttribute("onchange") || node.getAttribute("onclick") })));
  const note = async (step) => console.log(step, JSON.stringify(await controls(), null, 1));
  // Runs a page control; answers the server's HTML when it posted back.
  const act = async (name, script, arg) => {
    const nav = tab.waitForNavigation({ waitUntil: "load", timeout: 20_000 }).catch(() => null);
    const did = await tab.evaluate(script, arg);
    console.log(name, "->", JSON.stringify(did));
    const response = await nav;
    save(`${name}.html`, response ? await response.text() : await tab.content());
    console.log(name, response ? "full postback" : "no navigation (async or none)");
    await note(name);
    await wait(GAP);
  };
  const choose = (find) => {
    const select = [...document.querySelectorAll("select[id*='wucResult1']")].find((s) => new RegExp(find.select, "i").test(s.id) || [...s.options].some((o) => new RegExp(find.option, "i").test(o.textContent)));
    const option = select && [...select.options].find((o) => new RegExp(find.option, "i").test(o.textContent));
    if (option) {
      if (select.value === option.value) return `${select.id} already ${option.textContent.trim()}`;
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return `${select.id} = ${option.textContent.trim()}`;
    }
    const radio = [...document.querySelectorAll("input[type=radio][id*='wucResult1']")].find((r) => new RegExp(find.option, "i").test(r.labels?.[0]?.textContent || r.value));
    if (radio) { radio.click(); return `${radio.id} clicked`; }
    return null;
  };

  const first = await tab.goto("https://students.cuchd.in/result.aspx", { waitUntil: "load", timeout: 45_000 });
  save("1-final.html", await first.text());
  await note("1-final");
  await wait(GAP);
  await act("2-type-session", choose, { select: "ddlResultType", option: "^\\s*session" });
  await act("3-december", choose, { select: "^$", option: "dec\\w*[\\s,-]*(20)?26" });
  await act("4-regular", choose, { select: "^$", option: "^\\s*regular" });
  await act("5-show", () => { const b = document.querySelector("[id$='btnShowResult']"); b?.click(); return b?.id || null; });
} catch (error) {
  console.log("stopped:", error.message);
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
