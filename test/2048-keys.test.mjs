import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/2048/ports/web/index.html");
const pages = {
  source: () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  published: () => fs.readFileSync(path.join(root, "docs/play/2048.html"), "utf8"),
};

// Runs the page's game script with the window's keydown listeners kept, and the moves recorded.
function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Game2048"));
  const element = () => ({ style: {}, classList: { toggle() {} }, append() {}, focus() {}, addEventListener() {} });
  const elements = new Map();
  const el = (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const document = Object.assign(element(), { getElementById: el, createElement: element });
  const window = {};
  const listeners = {};
  vm.runInNewContext(script, {
    document, window, addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    score: el("score"), best: el("best"), msgtitle: el("msgtitle"), keep: el("keep"), restart: el("restart"), again: el("again"),
  });
  const moves = [];
  window.__game.move = (direction) => moves.push(direction);
  const press = (key, mods = {}) => {
    const e = { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods, defaultPrevented: false };
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (const fn of listeners.keydown ?? []) fn(e);
    return e.defaultPrevented;
  };
  return { press, moves };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name} 2048 page leaves Ctrl, Cmd and Alt shortcuts to the browser (issue #201)`, () => {
    const page = openPage(read());
    for (const key of ["a", "d", "s", "w", "ArrowUp", "ArrowLeft"]) {
      for (const mod of ["ctrlKey", "metaKey", "altKey"]) {
        assert.equal(page.press(key, { [mod]: true }), false, `${mod}+${key} should not be blocked`);
      }
    }
    assert.deepEqual(page.moves, []);
    // Plain keys still move: up, right, down, left.
    for (const key of ["ArrowUp", "d", "ArrowDown", "a"]) assert.equal(page.press(key), true, key);
    assert.deepEqual(page.moves, [0, 1, 2, 3]);
  });
}
