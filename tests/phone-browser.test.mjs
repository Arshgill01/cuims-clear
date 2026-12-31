// The built phone app in real Chrome and Firefox at phone size. Runs when
// CHROME_BIN / FIREFOX_BIN are set. The sample student only; nothing leaves
// localhost.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { launchBrowser } from "../work/e2e/browser-launch.mjs";
import { build, serve } from "../scripts/build-phone.mjs";

build();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (const browser of ["chrome", "firefox"]) {
  const bin = process.env[browser === "chrome" ? "CHROME_BIN" : "FIREFOX_BIN"];
  test(`the phone app in ${browser}`, { skip: !bin || !existsSync(bin), timeout: 60_000 }, async (t) => {
    const profile = mkdtempSync(path.join(tmpdir(), "cc-phone-"));
    const server = await serve();
    const home = `http://localhost:${server.address().port}/`;
    const app = await launchBrowser(browser, { profileDir: profile });
    t.after(async () => {
      await app.close();
      server.close();
      server.closeAllConnections();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    });
    const errors = [];
    const outside = [];
    const open = async (url, agent) => {
      const page = await app.newPage();
      if (agent) await page.setUserAgent(agent);
      await page.setViewport({ width: 390, height: 844, ...(browser === "chrome" ? { isMobile: true, hasTouch: true } : {}) });
      // A Mac set to reduce motion would hide a jump.
      if (browser === "chrome") await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => !/^(data|blob):/.test(request.url()) && !request.url().startsWith(home) && outside.push(request.url()));
      await page.goto(url);
      await page.waitForSelector("#view > *");
      return page;
    };
    const pressed = (page) => page.$$eval("[data-skip]", (list) => list.map((item) => item.getAttribute("aria-pressed") === "true"));

    const page = await open(home);
    assert.match(await page.$eval("#view", (node) => node.innerText), /sample student/i);
    await page.click("[data-sample]");
    await page.waitForSelector(".line");
    assert.equal(await page.$eval(".hero-room", (node) => node.textContent), "B2-304");
    assert.equal(new URL(page.url()).hash, "", "the code does not stay in the address");

    // Same size for a one-period class, a two-period lab and a long name, and
    // both times level with the lines beside them.
    const rows = await page.$$eval(".row", (list) => list.map((row) => {
      const line = (node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); };
      const middle = (rect) => rect.top + rect.height / 2;
      return { height: row.querySelector(".block").offsetHeight, left: row.querySelector(".block").offsetLeft, width: row.querySelector(".block").offsetWidth, off: [[".time", ".block b"], [".time span", ".block-line > span"]].map(([time, name]) => Math.abs(middle(line(row.querySelector(time).firstChild)) - middle(line(row.querySelector(name).firstChild)))) };
    }));
    for (const key of ["height", "left", "width"]) assert.equal(new Set(rows.map((row) => row[key])).size, 1, `every class has the same ${key}`);
    assert.ok(rows.every((row) => row.off.every((gap) => gap <= 1)), JSON.stringify(rows));

    const box = await (await page.$$("[data-skip]"))[1].boundingBox();
    const x = box.x + 40;
    const y = box.y + box.height / 2;
    const drag = async (dx, dy) => {
      if (browser === "chrome") {
        await page.touchscreen.touchStart(x, y);
        for (let i = 1; i <= 8; i += 1) await page.touchscreen.touchMove(x + (dx * i) / 8, y + (dy * i) / 8);
        await page.touchscreen.touchEnd();
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 8 });
        await page.mouse.up();
      }
      await wait(150);
    };
    // Where the class is on every frame, and how far along the days are.
    await page.evaluate(() => {
      document.querySelector(".strip").scrollLeft = 30;
      window.frames_ = [];
      const step = () => {
        const block = document.querySelectorAll("[data-skip]")[1];
        if (!block) return;
        window.frames_.push(new DOMMatrix(getComputedStyle(block).transform).e);
        requestAnimationFrame(step);
      };
      step();
    });
    await drag(40, 0);
    assert.deepEqual(await pressed(page), [false, false, false, false], "a short pull lets go");
    await drag(150, 0);
    assert.deepEqual(await pressed(page), [false, true, false, false], "a swipe skips that class, once");
    if (browser === "chrome") {
      await wait(350);
      const seen = await page.evaluate(() => window.frames_);
      const top = seen.lastIndexOf(Math.max(...seen));
      assert.ok(seen[top] > 25 && seen.at(-1) === 0, "the class follows the finger and comes home");
      assert.ok(seen.slice(top).filter((value) => value > 0 && value < seen[top]).length >= 3, "gliding, not in one jump");
    }
    assert.equal(await page.$eval(".strip", (node) => node.scrollLeft), 30, "the days stay where they were");
    assert.match(await page.$eval("[aria-pressed=true] b", (node) => getComputedStyle(node).textDecorationLine), /line-through/);
    assert.match(await page.$eval(".impact", (node) => node.innerText), /You can skip this[\s\S]*Overall/);
    await page.focus("[data-skip][aria-pressed=true]");
    await page.keyboard.press("Enter");
    await wait(100);
    assert.deepEqual(await pressed(page), [false, false, false, false], "and the keyboard undoes it");
    assert.equal(await page.evaluate(() => document.activeElement.hasAttribute("data-skip")), true, "focus stays on the class");

    for (const tab of ["attendance", "ahead", "you", "today"]) {
      await page.click(`[data-tab=${tab}]`);
      const wide = await page.$$eval("#view *", (list) => list.filter((node) => node.getBoundingClientRect().right > innerWidth + 1 && !node.closest(".strip, .slash")).length);
      assert.equal(wide, 0, `${tab} fits the screen`);
    }

    // Handing it to another phone, which starts empty.
    const link = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("cuims-clear-phone"));
      localStorage.clear();
      return `${location.origin}/#c=${saved.code}&sample`;
    });
    const other = await open(link);
    assert.equal(await other.$eval(".hero-room", (node) => node.textContent), "B2-304");

    // An iPhone's Home Screen app starts from the address alone.
    await other.evaluate(() => localStorage.clear());
    const iphone = await open(link, "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1");
    assert.match(iphone.url(), /#c=[\w-]+&sample$/, "so the code stays in it there");
    assert.deepEqual([await other.$$eval("link[rel=manifest]", (list) => list.length), await iphone.$$eval("link[rel=manifest]", (list) => list.length)], [1, 0], "and no manifest replaces that address");
    await iphone.click("[data-tab=you]");
    await iphone.click("[data-copy]");
    await iphone.waitForFunction(() => document.querySelector("[data-copy]").textContent === "Copied");
    await iphone.click("[data-tab=today]");

    // Without signal.
    await iphone.evaluate(() => navigator.serviceWorker.ready);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await iphone.reload();
    await iphone.waitForSelector(".hero-room");
    assert.equal(await iphone.$eval(".hero-room", (node) => node.textContent), "B2-304", "opens with the server gone");

    assert.deepEqual(errors, []);
    assert.deepEqual(outside, [], "no request leaves the app");
  });
}
