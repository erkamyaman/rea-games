// Run with: npm test
// Runs the Blocks play page's script against a minimal browser stand-in and checks the polite live region.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/blocks/ports/web/index.html");
const pages = {
  "games/blocks/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/blocks.html": () => fs.readFileSync(path.join(root, "docs/play/blocks.html"), "utf8"),
};

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Blocks"));
  const ctx2d = new Proxy({}, { get: () => () => {} });
  const elements = new Map();
  const live = [];
  const el = (id) => {
    if (!elements.has(id)) {
      let text = "";
      const listeners = {};
      elements.set(id, {
        width: 300, height: 600,
        classList: { toggle() {} },
        getContext: () => ctx2d,
        blur() {},
        listeners,
        addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
        get textContent() { return text; },
        set textContent(v) { if (id === "live") live.push(v); text = v; },
      });
    }
    return elements.get(id);
  };
  const listeners = {};
  let frame = null, now = 0;
  const addListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
  const document = { getElementById: el, querySelectorAll: () => [], addEventListener: addListener };
  vm.runInNewContext(script, {
    document,
    window: {},
    Math,
    localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; },
  });
  const tick = () => { now += 17; frame(now); };
  const key = (k) => { for (const fn of listeners.keydown ?? []) fn({ key: k, preventDefault() {} }); tick(); };
  const click = (id) => { for (const fn of el(id).listeners.click ?? []) fn(); tick(); };
  tick();
  return { tick, key, click, live, text: (id) => el(id).textContent };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: has a polite live region for game over`, () => {
    assert.match(read(), /id="live"[^>]*aria-live="polite"/);
  });

  test(`${name}: announces the start once and the end once, with points and rows`, () => {
    const page = openPage(read());
    for (let i = 0; i < 30; i++) page.tick();
    assert.deepEqual(page.live, []);
    page.key(" ");
    for (let i = 0; i < 30; i++) page.tick();
    assert.deepEqual(page.live, ["Playing"]);
    for (let i = 0; i < 20000 && page.live.length === 1; i++) page.key("ArrowDown");
    assert.equal(page.live.length, 2, "the game ended");
    assert.match(page.live[1], /^Game over, \d+ points, \d+ rows$/);
    assert.equal(page.live[1], `Game over, ${page.text("msgsub").match(/^(\d+) points, (\d+) rows/).slice(1).join(" points, ")} rows`);
    for (let i = 0; i < 30; i++) page.tick();
    assert.equal(page.live.length, 2);
  });

  test(`${name}: giving up, and New game while playing, are each announced once`, () => {
    const page = openPage(read());
    page.click("restart");
    assert.deepEqual(page.live, ["Playing"]);
    page.key("Escape");
    assert.deepEqual(page.live, ["Playing", "Game over, 0 points, 0 rows"]);
    page.key(" ");
    page.click("restart");
    for (let i = 0; i < 30; i++) page.tick();
    assert.deepEqual(page.live, ["Playing", "Game over, 0 points, 0 rows", "Playing", "New game"]);
  });
}
