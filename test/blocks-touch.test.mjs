// Run with: npm test
// Runs the Blocks play page's script against a small browser stand-in and checks that the on-screen pad
// presses a key once on pointerdown, repeats it while held, and stops on every release event.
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
const PAD_KEYS = ["left", "up", "down", "right"];

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Blocks"));
  const ctx2d = new Proxy({}, { get: () => () => {} });
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        width: 300, height: 600,
        classList: { toggle() {} },
        getContext: () => ctx2d,
        blur() {},
        listeners: {},
        addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); },
        textContent: "",
      });
    }
    return elements.get(id);
  };
  const pad = PAD_KEYS.map((k) => {
    const button = el("pad-" + k);
    button.dataset = { k };
    return button;
  });
  const presses = [];
  // The game keeps its pending input in an array built in this context. Recording pushes of key names
  // observes the real press() calls made by the page's own pointer handlers.
  const timers = new Map();
  let nextTimer = 0;
  const setInterval = (fn) => { timers.set(++nextTimer, fn); return nextTimer; };
  const clearInterval = (id) => { timers.delete(id); };
  const document = { getElementById: el, querySelectorAll: (q) => (q === "#pad button" ? pad : []), addEventListener() {} };
  const sandbox = {
    document,
    window: {},
    Math,
    localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => 0 },
    requestAnimationFrame() {},
    setInterval,
    clearInterval,
    __record: (k) => presses.push(k),
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(`
    const nativePush = Array.prototype.push;
    const padKeys = ${JSON.stringify(PAD_KEYS)};
    Array.prototype.push = function (...items) {
      for (const item of items) if (padKeys.includes(item)) globalThis.__record(item);
      return nativePush.apply(this, items);
    };
  `, context);
  vm.runInContext(script, context);
  const fire = () => { for (const fn of [...timers.values()]) fn(); };
  return {
    presses: () => [...presses],
    button: (k) => pad.find((b) => b.dataset.k === k),
    fire,
    timers: () => timers.size,
  };
}

const down = { preventDefault() {} };

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: holding the left pad button repeats the press until pointerup`, () => {
    const page = openPage(read());
    const left = page.button("left");
    left.listeners.pointerdown[0](down);
    assert.deepEqual(page.presses(), ["left"]);
    page.fire();
    page.fire();
    assert.deepEqual(page.presses(), ["left", "left", "left"]);
    for (const fn of left.listeners.pointerup) fn({});
    assert.equal(page.timers(), 0);
    page.fire();
    assert.deepEqual(page.presses(), ["left", "left", "left"], "no press after release");
  });

  for (const release of ["pointercancel", "pointerleave"]) {
    test(`${name}: ${release} on the pad button also stops the repeat`, () => {
      const page = openPage(read());
      const right = page.button("right");
      right.listeners.pointerdown[0](down);
      page.fire();
      assert.equal(page.presses().length, 2);
      for (const fn of right.listeners[release]) fn({});
      assert.equal(page.timers(), 0);
      page.fire();
      assert.equal(page.presses().length, 2, `no press after ${release}`);
    });
  }

  test(`${name}: the rotate button presses once and never repeats`, () => {
    const page = openPage(read());
    const up = page.button("up");
    up.listeners.pointerdown[0](down);
    assert.deepEqual(page.presses(), ["up"]);
    page.fire();
    page.fire();
    assert.equal(page.timers(), 0);
    assert.deepEqual(page.presses(), ["up"]);
  });

  test(`${name}: every pad button presses its own key`, () => {
    const page = openPage(read());
    for (const k of PAD_KEYS) {
      page.button(k).listeners.pointerdown[0](down);
      for (const fn of page.button(k).listeners.pointerup) fn({});
    }
    assert.deepEqual(page.presses(), PAD_KEYS);
  });
}
