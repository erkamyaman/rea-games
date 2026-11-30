// Run with: npm test
// Runs the Cruel Mines play page's script against a small stand-in for the browser with a clock the test moves, and
// checks the hint: pressed after the page sat idle, it must show for its second, then hide.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/cruel-mines/ports/web/index.html");
const pages = {
  "games/cruel-mines/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/cruel-mines.html": () => fs.readFileSync(path.join(root, "docs/play/cruel-mines.html"), "utf8"),
};
const CELL = 30;

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("createState"));
  const elements = new Map();
  const make = () => {
    const listeners = {};
    let text = "";
    const kids = [];
    return {
      listeners, dataset: {}, disabled: false, width: 0, height: 0,
      get textContent() { return text; },
      set textContent(v) { text = String(v); },
      classList: { toggle() {} },
      setAttribute() {},
      appendChild: (k) => kids.push(k),
      querySelectorAll: () => kids,
      addEventListener: (type, fn) => { listeners[type] = fn; },
    };
  };
  const el = (id) => { if (!elements.has(id)) elements.set(id, make()); return elements.get(id); };
  const board = el("board");
  board.getContext = () => new Proxy({}, { get: () => () => {} });
  board.getBoundingClientRect = () => ({ left: 0, top: 0, width: board.width, height: board.height });
  let now = 0, interval = null;
  vm.runInNewContext(script, {
    document: { getElementById: el, createElement: make, documentElement: { dataset: {} } },
    window: {},
    Math,
    performance: { now: () => now },
    setInterval: (fn) => { interval = fn; },
  });
  return {
    el,
    wait: (ms) => { now += ms; },
    tick: () => interval(),
    press: (id) => el(id).listeners.click(),
    click: (x, y) => board.listeners.click({ button: 0, clientX: x * CELL + 1, clientY: y * CELL + 1 }),
  };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: a hint pressed after the page sat idle shows for a second, then hides`, () => {
    const page = openPage(read());
    page.wait(5000);
    page.press("hint");
    assert.equal(page.el("message").textContent, "You can play anywhere!");
    page.wait(600);
    page.tick();
    assert.equal(page.el("message").textContent, "You can play anywhere!");
    page.wait(500);
    page.tick();
    assert.equal(page.el("message").textContent, "");
  });

  test(`${name}: the first click is safe, and a hint after it is about the board`, () => {
    const page = openPage(read());
    page.wait(3000);
    page.click(5, 5);
    assert.equal(page.el("status").textContent, "Mines: 0/20");
    page.wait(3000);
    page.press("hint");
    assert.match(page.el("message").textContent, /^(There are safe cells\.|There are no safe cells, but you can guess\.|All surrounding cells are deadly\. You need to play elsewhere\.)$/);
  });
}
