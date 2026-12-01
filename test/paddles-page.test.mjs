// Run with: npm test
// Runs the Paddles play page's script against a tiny stand-in for the browser, and checks what the menu title and
// the screen reader live region say.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/paddles/ports/web/index.html");
const pages = {
  "games/paddles/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/paddles.html": () => fs.readFileSync(path.join(root, "docs/play/paddles.html"), "utf8"),
};

function openPage(html, { confirm = true } = {}) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Paddles"));
  const ctx2d = new Proxy({}, { get: () => () => {} });
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      const listeners = {};
      elements.set(id, { textContent: "", style: {}, classList: { toggle() {} }, listeners,
        addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 480 }) });
    }
    return elements.get(id);
  };
  el("c").getContext = () => ctx2d;
  el("c").width = 640; el("c").height = 480;
  const listeners = {};
  let frame = null, now = 0;
  const document = {
    getElementById: el,
    querySelectorAll: () => [],
    documentElement: { dataset: {} },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
  };
  const window = { devicePixelRatio: 1, confirm: () => confirm, addEventListener() {} };
  // the page keeps its game to itself; the tests read it through `seen.game`
  const seen = {};
  vm.runInNewContext(script.replace("const game = new Paddles(", "const game = seen.game = new Paddles("), {
    document, window, Math, seen,
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; },
  });
  const tick = (ms = 16) => { now += ms; frame(now); };
  const key = (k) => {
    const e = { key: k, repeat: false, preventDefault() {} };
    for (const fn of listeners.keydown) fn(e);
    for (const fn of listeners.keyup) fn(e);
    tick();
  };
  tick();
  // one keydown or keyup event; returns whether the page blocked the browser's own handling of it
  const send = (type, k, mods = {}) => {
    const e = { key: k, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods, defaultPrevented: false };
    e.preventDefault = () => { e.defaultPrevented = true; };
    for (const fn of listeners[type]) fn(e);
    return e.defaultPrevented;
  };
  const pointer = (type, pointerId, clientX, clientY) => {
    const e = { pointerId, clientX, clientY };
    for (const fn of el("c").listeners[type] ?? []) fn(e);
  };
  return { key, send, pointer, tick, game: seen.game, title: () => el("msgtitle").textContent, live: () => el("live").textContent };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: giving a game up with Esc says the game ended, with the score`, () => {
    const page = openPage(read());
    assert.equal(page.title(), "Paddles");
    page.key("0");
    assert.equal(page.live(), "Left 0, Right 0");
    page.key("Escape");
    assert.equal(page.title(), "Game ended");
    assert.equal(page.live(), "Game ended, Left 0, Right 0");
    // a new game goes back to the running score
    page.key("0");
    assert.equal(page.live(), "Left 0, Right 0");
  });

  test(`${name}: saying no to "Give up this game?" keeps the game going`, () => {
    const page = openPage(read(), { confirm: false });
    page.key("0");
    page.key("Escape");
    assert.equal(page.live(), "Left 0, Right 0");
  });

  test(`${name}: a won game still names the winner`, () => {
    const page = openPage(read());
    page.key("0");
    // two computer paddles play it out; 9 points take well under ten minutes of game time
    for (let i = 0; i < 60 * 600 && !/wins/.test(page.live()); i++) page.tick();
    assert.match(page.title(), /^(Left|Right) wins 9 to \d$/);
    assert.equal(page.live(), page.title());
  });

  test(`${name}: Ctrl and Cmd shortcuts are left to the browser (issue #202)`, () => {
    const page = openPage(read());
    for (const mod of ["ctrlKey", "metaKey"]) {
      for (const k of ["p", "P", "0", "1", "q", "ArrowUp"]) {
        assert.equal(page.send("keydown", k, { [mod]: true }), false, `${mod}+${k} keydown should not be blocked`);
        assert.equal(page.send("keyup", k, { [mod]: true }), false, `${mod}+${k} keyup should not be blocked`);
      }
    }
    // Ctrl+0 and Cmd+0 (reset zoom) did not start Watch mode from the menu
    assert.equal(page.game.playing, false);
    assert.equal(page.title(), "Paddles");
    // plain keys work as before: 2 starts a two-player game, P moves the right paddle up while held
    assert.equal(page.send("keydown", "2"), true);
    assert.equal(page.game.playing, true);
    assert.equal(page.send("keydown", "p"), true);
    assert.equal(page.game.paddles[1].up, 1);
    assert.equal(page.send("keyup", "p"), true);
    assert.equal(page.game.paddles[1].up, 0);
    // Ctrl+P while playing does not move the paddle
    page.send("keydown", "p", { ctrlKey: true });
    assert.equal(page.game.paddles[1].up, 0);
    // a key let go while Ctrl is down still stops the paddle
    page.send("keydown", "q");
    assert.equal(page.game.paddles[0].up, 1);
    page.send("keyup", "q", { ctrlKey: true });
    assert.equal(page.game.paddles[0].up, 0);
  });

  test(`${name}: two-player touch controls track both paddles independently (issue #231)`, () => {
    const page = openPage(read());
    page.key("2");
    const leftY = page.game.paddles[0].y - 10;
    const rightY = page.game.paddles[1].y - 10;
    page.pointer("pointerdown", 11, 100, leftY);
    page.pointer("pointerdown", 22, 540, rightY);
    page.tick(100);
    assert.equal(page.game.paddles[0].up, 1);
    assert.equal(page.game.paddles[1].up, 1);
    assert.notEqual(page.game.paddles[0].y, 210);
    assert.notEqual(page.game.paddles[1].y, 210);
    page.pointer("pointerup", 11, 100, leftY);
    page.tick(100);
    assert.equal(page.game.paddles[0].up, 0);
    assert.equal(page.game.paddles[1].up, 1);
    page.pointer("pointercancel", 22, 540, rightY);
    assert.equal(page.game.paddles[1].up, 0);
  });
}
