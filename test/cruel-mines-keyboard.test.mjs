// Run with: npm test
// Runs the Cruel Mines play page's script against a small stand-in for the browser and checks that the board can be
// played with a keyboard: it takes focus, focus shows a cursor, arrows move it and stop at the edges, Enter or Space
// acts like a left click, F like the right button (or the middle one on a number), Ctrl, Cmd and Alt shortcuts are
// left to the browser, and the cursor cell is announced through #live only while the board has focus. Mouse play is
// covered by cruel-mines-page.test.mjs.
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

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("createState"));
  const elements = new Map();
  const calls = [];
  const make = () => {
    const listeners = {};
    let text = "";
    const kids = [];
    return {
      listeners, dataset: {}, disabled: false, width: 0, height: 0, writes: 0,
      get textContent() { return text; },
      set textContent(v) { text = String(v); this.writes++; },
      classList: { toggle() {} },
      setAttribute() {},
      appendChild: (k) => kids.push(k),
      querySelectorAll: () => kids,
      addEventListener: (type, fn) => { listeners[type] = fn; },
    };
  };
  const el = (id) => { if (!elements.has(id)) elements.set(id, make()); return elements.get(id); };
  const board = el("board");
  board.getContext = () => new Proxy({}, { get: (t, p) => (...args) => { if (p === "strokeRect") calls.push(args); } });
  board.getBoundingClientRect = () => ({ left: 0, top: 0, width: board.width, height: board.height });
  vm.runInNewContext(script, {
    document: { getElementById: el, createElement: make, documentElement: { dataset: {} } },
    window: {},
    Math,
    performance: { now: () => 0 },
    setInterval() {},
  });
  const key = (k, extra = {}) => {
    const e = { key: k, ctrlKey: false, metaKey: false, altKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
    board.listeners.keydown(e);
    return e;
  };
  const live = el("live");
  return {
    el, key, live, board,
    focus: () => board.listeners.focus(),
    blur: () => board.listeners.blur(),
    // the cursor cell as the page announces it: [row, column, what]
    at: () => { const m = live.textContent.match(/Row (\d+), column (\d+), (.+)$/); return m && [+m[1], +m[2], m[3]]; },
    cols: () => board.width / 30,
    rows: () => board.height / 30,
    strokes: () => calls.length,
  };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: the board takes focus and shows a cursor only while it has it`, () => {
    assert.match(read(), /<canvas id="board" tabindex="0"/);
    const page = openPage(read());
    assert.equal(page.strokes(), 0, "no cursor before focus");
    assert.equal(page.at(), null, "no cell announced before focus");
    page.focus();
    assert.ok(page.strokes() > 0, "focus draws the cursor");
    assert.deepEqual(page.at(), [1, 1, "hidden"]);
    page.blur();
    const after = page.strokes();
    page.key("ArrowRight");
    assert.equal(page.strokes(), after, "no cursor after blur");
    assert.equal(page.at(), null, "no cell announced after blur");
  });

  test(`${name}: arrows move the cursor and stop at the edges`, () => {
    const page = openPage(read());
    page.focus();
    assert.equal(page.key("ArrowLeft").prevented, true);
    assert.equal(page.key("ArrowUp").prevented, true);
    assert.deepEqual(page.at().slice(0, 2), [1, 1]);
    for (let i = 0; i < page.cols() + 3; i++) page.key("ArrowRight");
    for (let i = 0; i < page.rows() + 3; i++) page.key("ArrowDown");
    assert.deepEqual(page.at().slice(0, 2), [page.rows(), page.cols()]);
    page.key("ArrowLeft");
    page.key("ArrowUp");
    assert.deepEqual(page.at().slice(0, 2), [page.rows() - 1, page.cols() - 1]);
  });

  test(`${name}: the announcement changes with the cursor and is written only when it does`, () => {
    const page = openPage(read());
    page.focus();
    const writes = page.live.writes;
    page.key("ArrowLeft"); // already at the edge: nothing changes
    assert.equal(page.live.writes, writes);
    page.key("ArrowRight");
    assert.equal(page.live.writes, writes + 1);
    assert.deepEqual(page.at(), [1, 2, "hidden"]);
  });

  for (const k of ["Enter", " "]) {
    test(`${name}: ${k === " " ? "Space" : k} reveals the cursor cell (the first one is safe)`, () => {
      const page = openPage(read());
      page.focus();
      for (let i = 0; i < 5; i++) { page.key("ArrowRight"); page.key("ArrowDown"); }
      assert.deepEqual(page.at(), [6, 6, "hidden"]);
      assert.equal(page.key(k).prevented, true);
      assert.match(page.at()[2], /^(empty|[1-8])$/, "the first reveal is safe");
      assert.equal(page.el("status").textContent, "Mines: 0/20");
    });
  }

  test(`${name}: with Flag mode on, Enter flags instead of revealing`, () => {
    const page = openPage(read());
    page.el("flagmode").listeners.click();
    page.focus();
    page.key("ArrowDown");
    page.key("Enter");
    assert.deepEqual(page.at(), [2, 1, "flagged"]);
    assert.equal(page.el("status").textContent, "Mines: 1/20");
  });

  test(`${name}: a smaller board keeps the cursor on it`, () => {
    const page = openPage(read());
    page.focus();
    for (let i = 0; i < 12; i++) { page.key("ArrowRight"); page.key("ArrowDown"); }
    assert.deepEqual(page.at().slice(0, 2), [10, 10]);
    page.el("sizes").querySelectorAll()[0].listeners.click(); // 8 x 8
    assert.equal(page.cols(), 8);
    assert.deepEqual(page.at().slice(0, 2), [8, 8]);
    page.key("ArrowRight");
    assert.deepEqual(page.at().slice(0, 2), [8, 8], "the arrows stop at the new edge");
  });

  test(`${name}: F flags a hidden cell, then marks it "?", then clears it`, () => {
    const page = openPage(read());
    page.focus();
    page.key("ArrowRight");
    assert.equal(page.key("f").prevented, true);
    assert.deepEqual(page.at(), [1, 2, "flagged"]);
    assert.equal(page.el("status").textContent, "Mines: 1/20");
    page.key("F");
    assert.deepEqual(page.at(), [1, 2, "marked with a question mark"]);
    page.key("f");
    assert.deepEqual(page.at(), [1, 2, "hidden"]);
    assert.equal(page.el("status").textContent, "Mines: 0/20");
  });

  test(`${name}: Ctrl, Cmd and Alt shortcuts are left to the browser`, () => {
    const page = openPage(read());
    page.focus();
    for (const mod of ["ctrlKey", "metaKey", "altKey"]) {
      for (const k of ["f", "ArrowRight", "ArrowLeft", "Enter"]) {
        assert.equal(page.key(k, { [mod]: true }).prevented, false, `${mod}+${k} must reach the browser`);
      }
    }
    assert.deepEqual(page.at(), [1, 1, "hidden"], "no shortcut moved, flagged or revealed anything");
  });

  test(`${name}: other keys are not taken`, () => {
    const page = openPage(read());
    page.focus();
    for (const k of ["Tab", "Escape", "x"]) assert.equal(page.key(k).prevented, false, k);
  });

  test(`${name}: a mouse press moves the cursor to the pressed cell, so the keys act on it`, () => {
    const page = openPage(read());
    page.focus();
    const at = (x, y, button) => ({ button, clientX: x * 30 + 1, clientY: y * 30 + 1, preventDefault() {} });
    page.board.listeners.mousedown(at(6, 2, 2));
    assert.deepEqual(page.at(), [3, 7, "flagged"]);
    page.key("f");
    assert.deepEqual(page.at(), [3, 7, "marked with a question mark"], "F acted on the right-clicked cell");
    page.key("f");
    page.board.listeners.mousedown(at(4, 5, 0));
    assert.deepEqual(page.at(), [6, 5, "hidden"], "a left press moves the cursor before the click lands");
    page.board.listeners.click(at(4, 5, 0));
    assert.match(page.at()[2], /^(empty|[1-8])$/);
    page.key("ArrowRight");
    assert.deepEqual(page.at().slice(0, 2), [6, 6], "the arrows go on from the pressed cell");
  });
}
