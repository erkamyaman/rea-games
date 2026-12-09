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
function openPage(html, store = {}, { realMoves = false } = {}) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Game2048"));
  const element = () => ({ style: {}, classList: { toggle() {} }, append() {}, focus() {}, addEventListener() {} });
  const elements = new Map();
  const el = (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const document = Object.assign(element(), { getElementById: el, createElement: element });
  const window = {};
  const listeners = {};
  vm.runInNewContext(script, {
    document, window, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    score: el("score"), best: el("best"), msgtitle: el("msgtitle"), keep: el("keep"), restart: el("restart"), again: el("again"),
  });
  const moves = [];
  if (!realMoves) window.__game.move = (direction) => moves.push(direction);
  const press = (key, mods = {}) => {
    const e = { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods, defaultPrevented: false };
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (const fn of listeners.keydown ?? []) fn(e);
    return e.defaultPrevented;
  };
  return { press, moves, window, el, text: (id) => String(el(id).textContent) };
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

  test(`${name} 2048 page takes WASD in upper case too (CapsLock, Shift)`, () => {
    const page = openPage(read());
    for (const key of ["W", "D", "S", "A"]) assert.equal(page.press(key, { shiftKey: true }), true, key);
    assert.deepEqual(page.moves, [0, 1, 2, 3]);
    assert.equal(page.press("D", { ctrlKey: true }), false, "Ctrl+D is still the browser's");
  });

  test(`${name} 2048 page ignores a stored best that is not a score`, () => {
    for (const [stored, shown] of [["12", "12"], ["abc", "0"], ["-5", "0"], ["Infinity", "0"], ["1e999", "0"], ["3.7", "3"], ["", "0"]]) {
      assert.equal(openPage(read(), { "rea-2048-best": stored }).text("best"), shown, JSON.stringify(stored));
    }
  });
}

// The original 2048 saves { grid: { size, cells }, score, over, won, keepPlaying } after every move.
const tile = (x, y, value) => ({ position: { x, y }, value });
const savedGame = (extra = {}) => JSON.stringify({
  grid: { size: 4, cells: [[tile(0, 0, 2), null, null, tile(0, 3, 8)], [null, tile(1, 1, 4), null, null], [null, null, null, null], [null, null, null, tile(3, 3, 1024)]] },
  score: 1234, over: false, won: false, keepPlaying: false, ...extra,
});
const KEY = "rea-2048-game";
const board = (page) => JSON.parse(JSON.stringify(page.window.__game.snapshot().grid)); // out of the page's vm context

for (const [name, read] of Object.entries(pages)) {
  test(`${name} 2048 page restores the game in progress after a reload`, () => {
    const store = { [KEY]: savedGame() };
    const page = openPage(read(), store, { realMoves: true });
    assert.deepEqual(board(page), [[2, 0, 0, 8], [0, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1024]]);
    assert.equal(page.text("score"), "1234");
    assert.equal(page.text("best"), "1234", "best is at least the restored score");
    // Moves played after the restore are what the next reload sees.
    assert.equal(page.press("ArrowLeft"), true);
    const after = board(page);
    const reloaded = openPage(read(), store, { realMoves: true });
    assert.deepEqual(board(reloaded), after);
    assert.equal(reloaded.window.__game.score, page.window.__game.score);
  });

  test(`${name} 2048 page keeps the won and keep-playing flags across a reload`, () => {
    const won = openPage(read(), { [KEY]: savedGame({ won: true }) }, { realMoves: true });
    assert.equal(won.window.__game.terminated, true, "won, not yet kept: the message is up");
    const kept = openPage(read(), { [KEY]: savedGame({ won: true, keepPlaying: true }) }, { realMoves: true });
    assert.equal(kept.window.__game.terminated, false);
    // Pressing Keep playing is saved too.
    const store = { [KEY]: savedGame({ won: true }) };
    const page = openPage(read(), store, { realMoves: true });
    page.el("keep").onclick();
    assert.equal(JSON.parse(store[KEY]).keepPlaying, true);
    assert.equal(openPage(read(), store, { realMoves: true }).window.__game.terminated, false);
  });

  test(`${name} 2048 page clears the saved game at game over`, () => {
    const store = { [KEY]: savedGame() };
    const page = openPage(read(), store, { realMoves: true });
    assert.ok(KEY in store);
    page.window.__game.over = true;
    page.window.__draw();
    assert.equal(KEY in store, false, "the saved game is removed");
    const fresh = openPage(read(), store, { realMoves: true });
    assert.equal(fresh.window.__game.score, 0, "a reload after game over starts fresh");
    assert.equal(fresh.window.__game.empty().length, 14);
  });

  test(`${name} 2048 page ignores a saved game that was already over`, () => {
    const page = openPage(read(), { [KEY]: savedGame({ over: true }) }, { realMoves: true });
    assert.equal(page.window.__game.score, 0);
    assert.equal(page.window.__game.empty().length, 14);
  });

  test(`${name} 2048 page New game replaces the saved game`, () => {
    const store = { [KEY]: savedGame() };
    const page = openPage(read(), store, { realMoves: true });
    page.el("restart").onclick();
    assert.equal(page.window.__game.score, 0);
    assert.equal(JSON.parse(store[KEY]).score, 0);
    assert.equal(openPage(read(), store, { realMoves: true }).window.__game.score, 0);
  });

  test(`${name} 2048 page starts a new game when the saved value is broken or foreign`, () => {
    const broken = [
      "not json", "null", "[]", "{}", "42", '"text"',
      JSON.stringify({ grid: { cells: [[2]] }, score: 0 }),
      JSON.stringify({ grid: { cells: Array.from({ length: 4 }, () => Array(4).fill(null)) }, score: 0 }), // no tiles
      JSON.stringify({ grid: { cells: Array.from({ length: 4 }, () => Array(4).fill({ value: 3 })) }, score: 0 }), // 3 is not a tile
      JSON.stringify({ grid: { cells: Array.from({ length: 4 }, () => Array(4).fill({ value: "2" })) }, score: 0 }),
      JSON.stringify({ grid: { cells: Array.from({ length: 4 }, () => Array(4).fill({ value: 2 })) }, score: "abc" }),
      JSON.stringify({ grid: { cells: Array.from({ length: 4 }, () => Array(4).fill({ value: 2 })) }, score: -1 }),
      JSON.stringify({ grid: { cells: Array.from({ length: 4 }, () => [{ value: 4294967297 }, null, null, null]) }, score: 0 }), // 2**32 + 1 is not a power of two
      savedGame({ score: 1.5 }), // scores are whole numbers
      savedGame({ score: null }),
      // Full board, no equal neighbours: nothing can move, so it is not a game in progress.
      JSON.stringify({ grid: { cells: [0, 1, 2, 3].map((x) => [0, 1, 2, 3].map((y) => tile(x, y, 2 ** (1 + ((x + 2 * y) % 2) + 2 * (y % 2) + (x > 1 ? 4 : 0))))) }, score: 5 }),
    ];
    for (const stored of broken) {
      const page = openPage(read(), { [KEY]: stored }, { realMoves: true });
      const game = page.window.__game;
      assert.equal(game.score, 0, stored.slice(0, 60));
      assert.equal(game.empty().length, 14, stored.slice(0, 60));
    }
  });

  test(`${name} 2048 page still plays when localStorage throws`, () => {
    const page = openPage(read(), new Proxy({}, { get() { throw new Error("blocked"); } }), { realMoves: true });
    assert.equal(page.window.__game.empty().length, 14);
  });
}
