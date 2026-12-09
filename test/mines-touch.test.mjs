// Run with: npm test
// Runs the Mines play page's script against a tiny stand-in for the browser, and checks that the Flag button lets a
// tap (which arrives as a left click) place and remove flags while mouse play stays the same.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/mines/ports/web/index.html");
const pages = {
  "games/mines/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/mines.html": () => fs.readFileSync(path.join(root, "docs/play/mines.html"), "utf8"),
};
const CELL = 26;

function seededMath(seed) {
  let s = seed >>> 0;
  return Object.create(Math, { random: { value: () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32) } });
}

function openPage(html, { startInFlagMode = false } = {}) {
  let tick, now = 0;
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("createState"));
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      const listeners = {}, attrs = {};
      elements.set(id, {
        listeners, attrs, dataset: {}, textContent: "",
        classList: { toggle() {} },
        setAttribute: (k, v) => { attrs[k] = v; },
        addEventListener: (type, fn) => { listeners[type] = fn; },
      });
    }
    return elements.get(id);
  };
  const board = el("board");
  board.getContext = () => new Proxy({}, { get: () => () => {} });
  board.getBoundingClientRect = () => ({ left: 0, top: 0, width: board.width, height: board.height });
  const easy = el("diff-easy");
  easy.dataset.diff = "easy";
  vm.runInNewContext(script, {
    document: { getElementById: el, querySelectorAll: (q) => (q === "[data-diff]" ? [easy] : []) },
    Math: seededMath(1),
    performance: { now: () => now },
    setInterval(fn) { tick = fn; },
  });
  const click = (x, y, button = 0) => board.listeners.mouseup({ button, clientX: x * CELL + 1, clientY: y * CELL + 1 });
  easy.listeners.click();
  if (startInFlagMode) el("btn-flag").listeners.click();
  click(15, 10);
  // the first hidden tile in reading order, found by flagging with a right click and taking the flag back
  let hidden = null;
  for (let i = 0; i < 600 && !hidden; i++) {
    const at = [i % 30, Math.floor(i / 30)];
    click(...at, 2);
    if (el("hud-flags").textContent === "1") { hidden = at; click(...at, 2); }
  }
  return { el, click, hidden, tick: () => { now += 100; tick(); }, flags: () => el("hud-flags").textContent, flagButton: el("btn-flag") };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: Flag mode reveals the first tile on a fresh board and after Reset`, () => {
    const page = openPage(read(), { startInFlagMode: true });
    const checkClockStarted = () => {
      for (let i = 0; i < 20; i++) page.tick();
      assert.equal(page.el("hud-time").textContent, "2s");
    };
    checkClockStarted();
    page.click(...page.hidden);
    assert.equal(page.flags(), "1");
    page.click(...page.hidden);
    assert.equal(page.flags(), "0");

    page.el("btn-reset").listeners.click();
    assert.equal(page.el("hud-time").textContent, "0s");
    page.click(15, 10);
    checkClockStarted();
  });

  test(`${name}: with the Flag button on, a tap places and removes a flag`, () => {
    const page = openPage(read());
    assert.ok(page.hidden);
    assert.equal(page.flags(), "0");
    page.flagButton.listeners.click();
    assert.equal(page.flagButton.attrs["aria-pressed"], "true");
    page.click(...page.hidden);
    assert.equal(page.flags(), "1");
    page.click(...page.hidden);
    assert.equal(page.flags(), "0");
    page.flagButton.listeners.click();
    assert.equal(page.flagButton.attrs["aria-pressed"], "false");
  });

  test(`${name}: with the Flag button off, a right click still flags and a left click does not`, () => {
    const page = openPage(read());
    page.click(...page.hidden, 2);
    assert.equal(page.flags(), "1");
    page.click(...page.hidden, 2);
    assert.equal(page.flags(), "0");
    page.click(...page.hidden);
    assert.equal(page.flags(), "0");
  });
}

// A phone shows the board at 24 px a cell inside a wrapper that scrolls sideways: the canvas is 720 CSS px wide
// (the page's min-width) and the wrapper has been scrolled, so the canvas starts left of the screen. A tap must
// still open the cell under the finger. The page marks the cell it acted on with the keyboard cursor square once
// the board has focus, so the test reads that square back from the canvas calls.
function openNarrow(html, { cssWidth, scrollLeft }) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("createState"));
  const listeners = {}, squares = [];
  const board = {
    listeners, width: 780, height: 520, classList: { toggle() {} }, textContent: "", dataset: {},
    addEventListener: (type, fn) => { listeners[type] = fn; },
    getContext: () => new Proxy({}, { get: (_, name) => (...args) => { if (name === "strokeRect") squares.push(args); } }),
    getBoundingClientRect: () => ({ left: 10 - scrollLeft, top: 50, width: cssWidth, height: (cssWidth * 520) / 780 }),
  };
  const others = new Map();
  const el = (id) => (id === "board" ? board : (others.has(id) || others.set(id, { listeners: {}, dataset: {}, textContent: "", classList: { toggle() {} }, setAttribute() {}, addEventListener(t, f) { this.listeners[t] = f; } }), others.get(id)));
  const easy = el("diff-easy");
  easy.dataset.diff = "easy";
  vm.runInNewContext(script, {
    document: { getElementById: el, querySelectorAll: (q) => (q === "[data-diff]" ? [easy] : []) },
    Math: seededMath(1), performance: { now: () => 0 }, setInterval() {},
  });
  easy.listeners.click();
  board.listeners.focus();
  const cell = cssWidth / 30;
  // the middle of cell (x, y) as the finger sees it
  const tap = (x, y) => {
    squares.length = 0;
    board.listeners.mouseup({ button: 0, clientX: 10 - scrollLeft + (x + 0.5) * cell, clientY: 50 + (y + 0.5) * cell });
    const [px, py] = squares.at(-1);
    return [Math.round((px - 1.5) / CELL), Math.round((py - 1.5) / CELL)];
  };
  return { tap, hudFlags: () => el("hud-flags").textContent };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: on a phone-width layout a tap lands on the cell under the finger`, () => {
    for (const layout of [{ cssWidth: 720, scrollLeft: 0 }, { cssWidth: 720, scrollLeft: 383 }, { cssWidth: 745, scrollLeft: 20 }]) {
      const page = openNarrow(read(), layout);
      for (const [x, y] of [[0, 0], [1, 0], [14, 9], [15, 10], [28, 19], [29, 19], [29, 0], [0, 19]]) {
        assert.deepEqual(page.tap(x, y), [x, y], `${JSON.stringify(layout)} cell ${x},${y}`);
      }
    }
  });

  test(`${name}: the board stays at least 24 px a cell and scrolls inside its panel`, () => {
    const html = read();
    assert.match(html, /<div id="board-wrap" class="board-wrap[^"]*">\s*<canvas id="board"/);
    assert.match(html, /\.board-wrap\s*\{[^}]*overflow-x:\s*auto/);
    assert.match(html, /canvas\s*\{[^}]*min-width:\s*720px/, "30 columns x 24 px");
    assert.match(html, /\.shell\s*\{[^}]*\bwidth:\s*822px;[^}]*max-width:\s*100%/, "desktop panel as before (780 px board)");
  });
}
