// Run with: npm test
// Runs the Dino play page's script against a small browser stand-in and checks that the wrap and duck
// buttons queue the same jump and duck input the keyboard queues, including every release event.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/dino/ports/web/index.html");
const pages = {
  "games/dino/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/dino.html": () => fs.readFileSync(path.join(root, "docs/play/dino.html"), "utf8"),
};
const INPUTS = ["jump", "jumpUp", "duck", "duckUp", "enter"];

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Dino"));
  const ctx2d = new Proxy({}, { get: () => () => {} });
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      const listeners = {};
      elements.set(id, {
        style: {},
        listeners,
        getBoundingClientRect: () => ({ width: 600 }),
        getContext: () => ctx2d,
        addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
        textContent: "",
      });
    }
    return elements.get(id);
  };
  const queued = [];
  const sandbox = {
    document: { getElementById: el, documentElement: {}, addEventListener() {} },
    window: { devicePixelRatio: 1, addEventListener() {} },
    Math, Number, String,
    localStorage: { getItem: () => null, setItem() {} },
    getComputedStyle: () => ({}),
    performance: { now: () => 0 },
    requestAnimationFrame() {},
    addEventListener() {},
    __record: (input) => queued.push(input),
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(`
    const nativePush = Array.prototype.push;
    const inputs = ${JSON.stringify(INPUTS)};
    Array.prototype.push = function (...items) {
      for (const item of items) {
        if (item && typeof item === "object") {
          const keys = Object.keys(item);
          if (keys.length === 1 && inputs.includes(keys[0]) && item[keys[0]] === true) globalThis.__record(keys[0]);
        }
      }
      return nativePush.apply(this, items);
    };
  `, context);
  vm.runInContext(script, context);
  return {
    queued: () => [...queued],
    wrap: el("wrap"),
    duck: el("duck"),
  };
}

const down = { preventDefault() {} };
const fire = (element, type) => { for (const fn of element.listeners[type] ?? []) fn(down); };

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: tapping the game area queues a jump and lifting it releases the jump`, () => {
    const page = openPage(read());
    fire(page.wrap, "pointerdown");
    assert.deepEqual(page.queued(), ["jump"]);
    fire(page.wrap, "pointerup");
    assert.deepEqual(page.queued(), ["jump", "jumpUp"]);
  });

  test(`${name}: pointercancel on the game area also releases the jump`, () => {
    const page = openPage(read());
    fire(page.wrap, "pointerdown");
    fire(page.wrap, "pointercancel");
    assert.deepEqual(page.queued(), ["jump", "jumpUp"]);
  });

  test(`${name}: the duck button queues a duck and releases it on every release event`, () => {
    for (const release of ["pointerup", "pointercancel", "pointerleave"]) {
      const page = openPage(read());
      fire(page.duck, "pointerdown");
      assert.deepEqual(page.queued(), ["duck"]);
      fire(page.duck, release);
      assert.deepEqual(page.queued(), ["duck", "duckUp"], `${release} did not release the duck`);
    }
  });

  test(`${name}: the two touch targets do not queue each other's input`, () => {
    const page = openPage(read());
    fire(page.wrap, "pointerdown");
    fire(page.duck, "pointerdown");
    fire(page.wrap, "pointerup");
    assert.deepEqual(page.queued(), ["jump", "duck", "jumpUp"]);
  });
}
