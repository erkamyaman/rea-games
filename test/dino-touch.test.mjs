// Run with: npm test
// Compares Dino touch events with their keyboard equivalents on source and bundled pages.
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

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1])
    .find((body) => body.includes("new Dino"));
  const ctx2d = new Proxy({}, { get: () => () => {} });
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      const listeners = {};
      elements.set(id, {
        listeners, style: {}, textContent: "", width: 600, height: 150,
        getContext: () => ctx2d,
        getBoundingClientRect: () => ({ width: 600 }),
        addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
      });
    }
    return elements.get(id);
  };
  const globalListeners = {};
  const addGlobal = (type, fn) => { (globalListeners[type] ??= []).push(fn); };
  const window = {
    __tape: Array(200).fill(0.25),
    devicePixelRatio: 1,
    addEventListener: addGlobal,
  };
  const document = {
    documentElement: {},
    getElementById: el,
    addEventListener() {},
  };
  vm.runInNewContext(script, {
    document,
    window,
    addEventListener: addGlobal,
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    Math,
    localStorage: { getItem: () => null, setItem() {} },
    performance: { now: () => 0 },
    requestAnimationFrame() {},
  });
  return {
    el,
    emit(id, type) {
      const event = { preventDefault() {} };
      for (const fn of el(id).listeners[type] ?? []) fn(event);
    },
    key(type, code) {
      const event = { code, preventDefault() {} };
      for (const fn of globalListeners[type] ?? []) fn(event);
    },
    step: () => window.__rea.step(1000 / 60),
  };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: game-area pointerdown and pointerup match Space down and up`, () => {
    const touch = openPage(read());
    const keyboard = openPage(read());

    touch.emit("wrap", "pointerdown");
    keyboard.key("keydown", "Space");
    assert.deepEqual(touch.step(), keyboard.step());

    touch.emit("wrap", "pointerup");
    keyboard.key("keyup", "Space");
    assert.deepEqual(touch.step(), keyboard.step());
  });

  test(`${name}: pointercancel on the game area releases a jump`, () => {
    const touch = openPage(read());
    const keyboard = openPage(read());

    touch.emit("wrap", "pointerdown");
    keyboard.key("keydown", "Space");
    assert.deepEqual(touch.step(), keyboard.step());

    touch.emit("wrap", "pointercancel");
    keyboard.key("keyup", "Space");
    assert.deepEqual(touch.step(), keyboard.step());
  });

  for (const release of ["pointerup", "pointercancel", "pointerleave"]) {
    test(`${name}: duck ${release} matches ArrowDown release`, () => {
      const touch = openPage(read());
      const keyboard = openPage(read());

      touch.emit("duck", "pointerdown");
      keyboard.key("keydown", "ArrowDown");
      assert.deepEqual(touch.step(), keyboard.step());

      touch.emit("duck", release);
      keyboard.key("keyup", "ArrowDown");
      assert.deepEqual(touch.step(), keyboard.step());
    });
  }
}
