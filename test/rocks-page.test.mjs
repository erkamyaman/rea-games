// Run with: npm test
// Runs the Rocks play page's script against a tiny stand-in for the browser, and checks what the message and the screen
// reader live region say, and that a key let go before any frame ran still counts.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";
import { mulberry32 } from "../lib/rng.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/rocks/ports/web/index.html");
const pages = {
  "games/rocks/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/rocks.html": () => fs.readFileSync(path.join(root, "docs/play/rocks.html"), "utf8"),
};

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Rocks"));
  const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}) });
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, { textContent: "", style: {}, classList: { toggle(c, on) { if (on) classes.add(c); else classes.delete(c); }, contains: (c) => classes.has(c) }, addEventListener() {} });
    }
    return elements.get(id);
  };
  el("c").getContext = () => ctx2d;
  const listeners = {};
  // the touch pad's buttons, each keeping its own listeners
  const buttons = ["left", "right", "up", "space", "p"].map((key) => {
    const on = {};
    return { dataset: { key }, on, addEventListener: (type, fn) => { (on[type] ??= []).push(fn); } };
  });
  let frame = null, now = 0;
  const document = {
    getElementById: el,
    querySelectorAll: (q) => (q === "#pad button" ? buttons : []),
    documentElement: { dataset: {} },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
  };
  const window = { devicePixelRatio: 1, addEventListener() {} };
  // the page keeps its game to itself; the tests read it through `seen.game`
  const seen = {};
  // the page plays with Math.random; a seeded one keeps every run of the test the same
  const math = Object.create(Math);
  math.random = mulberry32(5);
  vm.runInNewContext(script.replace("const game = new Rocks(", "const game = seen.game = new Rocks("), {
    document, window, Math: math, seen,
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; },
  });
  const tick = (ms = 16) => { now += ms; frame(now); };
  const send = (type, k, code, target, mods = {}) => {
    const e = { key: k, code, target, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...mods, prevented: false, preventDefault() { this.prevented = true; } };
    for (const fn of listeners[type]) fn(e);
    return e;
  };
  const button = (key, type, e = {}) => {
    for (const fn of buttons.find((b) => b.dataset.key === key).on[type] ?? []) fn({ pointerId: 1, detail: 1, preventDefault() {}, ...e });
  };
  tick();
  return { send, button, tick, game: seen.game, title: () => el("msgtitle").textContent, live: () => el("live").textContent, shown: () => !el("msg").classList.contains("off") };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: Space starts a game, P pauses and resumes it`, () => {
    const page = openPage(read());
    page.tick();
    assert.equal(page.title(), "Rocks");
    assert.equal(page.live(), "Rocks, score 0, lives 0");
    page.send("keydown", " "); page.tick(); page.send("keyup", " ");
    for (let i = 0; i < 5; i++) page.tick();
    // the ship appears once the middle of the field is clear of rocks
    assert.ok(["spawn_ship", "run"].includes(page.game.state), page.game.state);
    assert.equal(page.shown(), false);
    assert.equal(page.live(), "score 0, lives 2");
    page.send("keydown", "p"); page.send("keyup", "p"); page.tick();
    assert.equal(page.title(), "Paused");
    page.send("keydown", "p"); page.send("keyup", "p"); page.tick();
    assert.equal(page.shown(), false);
  });

  test(`${name}: a key let go before any frame ran still counts for one frame`, () => {
    const page = openPage(read());
    page.tick();
    // down and up between two frames, like a quick tap on the Fire button: it starts the game
    page.send("keydown", " "); page.send("keyup", " ");
    page.tick();
    assert.equal(page.game.state, "start");
    // a quick tap of a turn key: held through the next frame, let go right after it
    page.send("keydown", "ArrowLeft"); page.send("keyup", "ArrowLeft");
    assert.equal(page.game.keys.left, true);
    page.tick();
    assert.equal(page.game.keys.left, false);
  });

  test(`${name}: Ctrl, Cmd and Alt shortcuts go to the browser, plain keys to the game`, () => {
    const page = openPage(read());
    page.tick();
    page.send("keydown", " "); page.tick(); page.send("keyup", " ");
    for (let i = 0; i < 5; i++) page.tick();
    for (const mod of ["ctrlKey", "metaKey", "altKey"]) {
      // Alt+Left is Back, Alt+D the address bar; a, d and w are game keys too
      for (const [k, code, action] of [["ArrowLeft", "ArrowLeft", "left"], ["d", "KeyD", "right"], ["w", "KeyW", "up"], ["a", "KeyA", "left"]]) {
        const down = page.send("keydown", k, code, undefined, { [mod]: true });
        assert.equal(down.prevented, false, `${mod}+${k} keydown must reach the browser`);
        page.tick();
        assert.equal(page.game.keys[action], false, `${mod}+${k} must not press ${action}`);
        const up = page.send("keyup", k, code, undefined, { [mod]: true });
        assert.equal(up.prevented, false, `${mod}+${k} keyup must reach the browser`);
      }
    }
    const plain = page.send("keydown", "ArrowLeft", "ArrowLeft");
    assert.equal(plain.prevented, true, "a plain Left Arrow is the game's");
    page.tick();
    assert.equal(page.game.keys.left, true);
    // let go while Alt is down: the turn still stops
    page.send("keyup", "ArrowLeft", "ArrowLeft", undefined, { altKey: true });
    page.tick();
    assert.equal(page.game.keys.left, false);
  });

  test(`${name}: an action held by two sources is let go only when both are`, () => {
    const page = openPage(read());
    page.tick();
    page.send("keydown", "ArrowLeft", "ArrowLeft"); page.send("keydown", "a", "KeyA");
    page.tick();
    page.send("keyup", "a", "KeyA"); page.tick();
    assert.equal(page.game.keys.left, true, "Left Arrow still holds it");
    page.button("left", "pointerdown"); page.send("keyup", "ArrowLeft", "ArrowLeft"); page.tick();
    assert.equal(page.game.keys.left, true, "the turn button still holds it");
    page.button("left", "pointerup"); page.button("left", "pointerleave");
    assert.equal(page.game.keys.left, false);
  });

  test(`${name}: a pad button pressed without a pointer is one tap`, () => {
    const page = openPage(read());
    page.tick();
    // a screen reader or Enter on a focused button sends a click with detail 0: Fire starts the game
    page.button("space", "click", { detail: 0 });
    page.tick();
    assert.equal(page.game.state, "start");
    // a finger's tap sends its own click (detail 1) after the pointer events: that click presses nothing more
    page.tick(); page.tick();
    page.button("up", "pointerdown"); page.button("up", "pointerup"); page.button("up", "click");
    assert.equal(page.game.keys.up, true, "held until the next frame");
    page.tick();
    assert.equal(page.game.keys.up, false);
  });

  test(`${name}: Space on a focused pad button is left to the button`, () => {
    const page = openPage(read());
    page.tick();
    const pause = { closest: (q) => (q === "#pad" ? {} : null) }; // the focused II button
    const down = page.send("keydown", " ", "Space", pause), up = page.send("keyup", " ", "Space", pause);
    assert.equal(down.prevented || up.prevented, false, "the browser's own click on the button still happens");
    page.tick();
    assert.equal(page.game.state, "waiting", "Space did not start a game as Fire");
    // focus anywhere else: Space is Fire, and starts the game
    page.send("keydown", " ", "Space", { closest: () => null }); page.send("keyup", " ", "Space", { closest: () => null });
    page.tick();
    assert.equal(page.game.state, "start");
  });

  test(`${name}: a stopped frame loop says how to go on`, () => {
    const page = openPage(read());
    page.tick();
    page.game.loops = 0; // what the original's error leaves (games/rocks/GAME.md, "Quirks")
    page.tick();
    assert.equal(page.title(), "The game stopped");
    page.send("keydown", "p"); page.send("keyup", "p");
    page.send("keydown", "p"); page.send("keyup", "p");
    page.tick();
    assert.equal(page.shown(), true);
    assert.equal(page.title(), "Rocks");
  });
}
