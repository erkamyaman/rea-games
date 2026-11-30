// Run with: npm test
// Exercises the Blocks touch pad against a tiny browser stand-in for both source and bundled pages.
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
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1])
    .find((body) => body.includes("new Blocks"));
  const ctx2d = new Proxy({}, { get: () => () => {} });
  const elements = new Map();
  const makeElement = (id) => {
    const listeners = {};
    return {
      id, width: 300, height: 600, dataset: {}, style: {}, textContent: "",
      listeners,
      classList: { toggle() {} },
      getContext: () => ctx2d,
      blur() {},
      addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    };
  };
  const el = (id) => {
    if (!elements.has(id)) elements.set(id, makeElement(id));
    return elements.get(id);
  };
  const buttons = ["left", "up", "down", "right"].map((key) => {
    const button = makeElement(`pad-${key}`);
    button.dataset.k = key;
    return button;
  });
  const documentListeners = {};
  const window = { __tape: Array(100).fill(0.25) };
  let nextTimer = 1;
  const timers = new Map();
  vm.runInNewContext(script, {
    document: {
      getElementById: el,
      querySelectorAll: (selector) => selector === "#pad button" ? buttons : [],
      addEventListener(type, fn) { (documentListeners[type] ??= []).push(fn); },
    },
    window,
    Math,
    localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => 0 },
    requestAnimationFrame() {},
    setInterval(fn) { const id = nextTimer++; timers.set(id, fn); return id; },
    clearInterval(id) { timers.delete(id); },
  });

  const step = () => window.__rea.step(1000 / 60);
  el("msg").listeners.pointerdown[0]({ preventDefault() {} });
  step();
  return {
    button: (key) => buttons.find((button) => button.dataset.k === key),
    step,
    timers,
  };
}

for (const [name, read] of Object.entries(pages)) {
  for (const release of ["pointerup", "pointercancel", "pointerleave"]) {
    test(`${name}: ${release} stops a held left-pad repeat`, () => {
      const page = openPage(read());
      const left = page.button("left");
      const before = page.step().current.x;
      left.listeners.pointerdown[0]({ preventDefault() {} });
      const once = page.step().current.x;
      assert.equal(once, before - 1, "pointerdown moves once immediately");
      assert.equal(page.timers.size, 1);

      const repeat = [...page.timers.values()][0];
      repeat();
      const held = page.step().current.x;
      assert.equal(held, once - 1, "the hold timer moves again");

      left.listeners[release][0]();
      assert.equal(page.timers.size, 0, `${release} clears the hold timer`);
      assert.equal(page.step().current.x, held, "no movement is queued after release");
    });
  }

  test(`${name}: rotate fires once and never starts a hold timer`, () => {
    const page = openPage(read());
    const rotate = page.button("up");
    const before = page.step().current.dir;
    rotate.listeners.pointerdown[0]({ preventDefault() {} });
    const once = page.step().current.dir;
    assert.notEqual(once, before);
    assert.equal(page.timers.size, 0);
    assert.equal(page.step().current.dir, once);
  });
}
