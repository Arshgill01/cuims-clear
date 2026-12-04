import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const read = (build, name) => readFileSync(new URL(`../outputs/cuims-clear-${build}/${name}`, import.meta.url), "utf8");

test("the Firefox build declares Firefox for Android at the same minimum as desktop; Chrome's manifest is untouched", () => {
  const firefox = JSON.parse(read("firefox", "manifest.json")).browser_specific_settings;
  assert.deepEqual(firefox.gecko_android, { strict_min_version: firefox.gecko.strict_min_version });
  assert.equal(JSON.parse(read("chrome", "manifest.json")).browser_specific_settings, undefined);
});

test("on Android the popup is a whole tab: the frame is marked before the first paint and fills the screen", () => {
  for (const [agent, mobile] of [["Mozilla/5.0 (Android 14; Mobile; rv:142.0) Gecko/142.0 Firefox/142.0", true], ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0; rv:142.0) Gecko/20100101 Firefox/142.0", false]]) {
    const classes = new Set();
    const context = vm.createContext({
      navigator: { userAgent: agent },
      document: { documentElement: { classList: { add: (name) => classes.add(name) } } },
      CuimsThemes: { applyToPopup() {}, mirrored: () => "clear", load: () => new Promise(() => {}) },
    });
    vm.runInContext(read("firefox", "theme-boot.js"), context);
    assert.equal(classes.has("is-mobile"), mobile, agent);
  }
  const css = read("firefox", "popup.css");
  assert.match(css, /html\.is-mobile,\s*html\.is-mobile body \{\s*width: 100%;\s*height: 100%;/);
  // Everything that writes to the toolbar icon checks the call exists first:
  // Firefox for Android has no toolbar icon to badge or redraw.
  for (const name of ["badge-bg.js", "update-bg.js", "theme-bg.js"]) assert.match(read("firefox", name), /if \(!(themes \|\| !)?action\?\.set(BadgeText|Icon)/, name);
});
