// Run with: npm test
// Runs the Mines play page's script against a tiny stand-in for the browser, and checks that the board can be played
// with a keyboard: focus shows a cursor, arrows move it, Enter/Space reveal, F flags (or chords a revealed number),
// the cursor tile is announced through #live only when it changes, and the cursor draws only while the board has
// focus. Mouse and touch play are unchanged (see mines-touch.test.mjs).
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

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("createState"));
  const calls = [];
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      const listeners = {}, attrs = {};
      let text = "";
      elements.set(id, {
        writes: 0, listeners, attrs, dataset: {},
        get textContent() { return text; },
        set textContent(v) { text = v; this.writes++; },
        classList: { toggle() {} },
        setAttribute: (k, v) => { attrs[k] = v; },
        addEventListener: (type, fn) => { listeners[type] = fn; },
      });
    }
    return elements.get(id);
  };
  const board = el("board");
  board.getContext = () => new Proxy({}, { get: (t, p) => (...args) => { if (p === "strokeRect") calls.push([p, ...args]); } });
  board.getBoundingClientRect = () => ({ left: 0, top: 0, width: board.width, height: board.height });
  const easy = el("diff-easy");
  easy.dataset.diff = "easy";
  vm.runInNewContext(script, {
    document: { getElementById: el, querySelectorAll: (q) => (q === "[data-diff]" ? [easy] : []) },
    Math: seededMath(1),
    performance: { now: () => 0 },
    setInterval() {},
  });
  const cursor = { x: 0, y: 0 };
  const click = (x, y, button = 0) => {
    board.listeners.mouseup({ button, clientX: x * CELL + 1, clientY: y * CELL + 1 });
    cursor.x = x; cursor.y = y;
  };
  const key = (k, extra = {}) => {
    const e = { key: k, ctrlKey: false, metaKey: false, altKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
    board.listeners.keydown(e);
    return e;
  };
  const focus = () => board.listeners.focus();
  const blur = () => board.listeners.blur();
  const moveTo = (x, y) => {
    while (cursor.x < x) { key("ArrowRight"); cursor.x++; }
    while (cursor.x > x) { key("ArrowLeft"); cursor.x--; }
    while (cursor.y < y) { key("ArrowDown"); cursor.y++; }
    while (cursor.y > y) { key("ArrowUp"); cursor.y--; }
  };
  return {
    el, click, key, focus, blur, moveTo, cursor,
    live: el("live"),
    easy: () => easy.listeners.click(),
    flags: () => el("hud-flags").textContent,
    strokeRects: () => calls.filter(([p]) => p === "strokeRect").map(([, ...args]) => args),
    // the first hidden tile in reading order, found by walking the cursor and reading the #live announcement.
    // Do not probe with right clicks: flagging then unflagging a tile leaves a 0 the chord counter reads as a
    // flag, so a later chord next to it can reveal a mine.
    findHidden() {
      for (let y = 0; y < 20; y++) {
        for (let x = 0; x < 30; x++) {
          this.moveTo(x, y);
          if (/, hidden$/.test(this.live.textContent)) return [x, y];
        }
      }
      return null;
    },
  };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: the board takes focus and the start screen names the keys`, () => {
    const html = read();
    assert.match(html, /<canvas id="board" tabindex="0"/);
    assert.match(html, /arrow keys to move, Enter or Space to reveal, and F to flag or chord/);
  });

  test(`${name}: arrows move the cursor, announce only when it changes, and stop at the edges`, () => {
    const page = openPage(read());
    page.easy();
    page.click(15, 10);
    page.focus();
    page.moveTo(0, 0);
    assert.match(page.live.textContent, /^Game on :\), 0 flags, Row 1, column 1, (hidden|flagged|empty|\d|mine)$/);
    const writes = page.live.writes;
    const left = page.key("ArrowLeft");
    assert.equal(left.prevented, true);
    assert.equal(page.live.writes, writes, "an arrow at the edge moves nothing, so #live is not rewritten");
    const up = page.key("ArrowUp");
    assert.equal(up.prevented, true);
    assert.equal(page.live.writes, writes);
    page.key("ArrowRight");
    assert.equal(page.live.writes, writes + 1);
    assert.match(page.live.textContent, /Row 1, column 2, /);
    page.key("ArrowDown");
    assert.match(page.live.textContent, /Row 2, column 2, /);
    const other = page.key("a");
    assert.equal(other.prevented, false);
    assert.match(page.live.textContent, /Row 2, column 2, /);
    const modified = page.key("ArrowRight", { ctrlKey: true });
    assert.equal(modified.prevented, false);
    assert.match(page.live.textContent, /Row 2, column 2, /);
  });

  test(`${name}: F flags and unflags the cursor tile, Enter and Space reveal it`, () => {
    const page = openPage(read());
    page.easy();
    page.click(15, 10);
    page.focus();
    const hidden = page.findHidden();
    assert.ok(hidden);
    page.moveTo(...hidden);
    assert.match(page.live.textContent, new RegExp(`Row ${hidden[1] + 1}, column ${hidden[0] + 1}, hidden$`));
    page.key("f");
    assert.equal(page.flags(), "1");
    assert.match(page.live.textContent, new RegExp(`Row ${hidden[1] + 1}, column ${hidden[0] + 1}, flagged$`));
    page.key("F");
    assert.equal(page.flags(), "0");
    assert.match(page.live.textContent, new RegExp(`Row ${hidden[1] + 1}, column ${hidden[0] + 1}, hidden$`));
    page.key("Enter");
    assert.match(
      page.live.textContent,
      new RegExp(`^Game on :\\), 0 flags, Row ${hidden[1] + 1}, column ${hidden[0] + 1}, (empty|\\d)$`),
      "with this seed the first hidden tile is safe, so the game goes on",
    );
    // a second hidden tile, revealed with Space instead of Enter
    const next = page.findHidden();
    assert.ok(next);
    page.moveTo(...next);
    page.key(" ");
    assert.match(
      page.live.textContent,
      new RegExp(`^(Game on :\\), 0 flags, Row ${next[1] + 1}, column ${next[0] + 1}, (empty|\\d)|Game over :\\(, 0 flags, Row ${next[1] + 1}, column ${next[0] + 1}, mine)$`),
    );
    assert.doesNotMatch(page.live.textContent, /hidden$/, "Space revealed the tile");
  });

  test(`${name}: F on a revealed number chords instead of flagging`, () => {
    const page = openPage(read());
    page.easy();
    page.click(15, 10);
    page.focus();
    // the first click never lands on a mine, so (15, 10) is revealed: a number or empty
    page.moveTo(15, 10);
    assert.match(page.live.textContent, /Row 11, column 16, (empty|\d)$/);
    page.key("f");
    assert.equal(page.flags(), "0", "no flags are placed by chording a number with no flags around it");
  });

  test(`${name}: the cursor draws only while the board has focus`, () => {
    const page = openPage(read());
    page.easy();
    page.click(15, 10);
    page.moveTo(0, 0);
    assert.deepEqual(page.strokeRects(), [], "no cursor before the board takes focus");
    page.focus();
    assert.deepEqual(page.strokeRects(), [[1.5, 1.5, 23, 23]], "cursor on the top-left tile while focused");
    page.key("ArrowRight");
    assert.deepEqual(page.strokeRects().at(-1), [27.5, 1.5, 23, 23], "cursor follows the arrow keys");
    const drawn = page.strokeRects().length;
    page.blur();
    assert.equal(page.strokeRects().length, drawn, "no cursor drawn after blur");
    assert.equal(page.live.textContent, "Game on :), 0 flags", "the cursor tile leaves #live on blur");
  });

  test(`${name}: a click moves the cursor to the clicked tile, so the keys act on it`, () => {
    const page = openPage(read());
    page.easy();
    page.click(15, 10);
    page.focus();
    assert.match(page.live.textContent, /Row 11, column 16, (empty|\d)$/);
    const hidden = page.findHidden();
    assert.ok(hidden);
    page.moveTo(0, 0);
    page.click(...hidden, 2);
    assert.equal(page.flags(), "1");
    assert.match(page.live.textContent, new RegExp(`Row ${hidden[1] + 1}, column ${hidden[0] + 1}, flagged$`));
    page.key("f");
    assert.equal(page.flags(), "0", "F unflagged the clicked tile, not the one the arrows left the cursor on");
    assert.match(page.live.textContent, new RegExp(`Row ${hidden[1] + 1}, column ${hidden[0] + 1}, hidden$`));
  });
}
