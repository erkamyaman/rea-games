// Run with: npm test
// Runs the Snake play page's script against a tiny stand-in for the browser, and checks what the message over the
// board, the screen reader live region and the HUD say as a game is started, paused, sped up and lost.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "games/snake/ports/web/index.html");
const pages = {
  "games/snake/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/snake.html": () => fs.readFileSync(path.join(root, "docs/play/snake.html"), "utf8"),
};

function openPage(html) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("new Snake"));
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      const listeners = {}, classes = new Set();
      elements.set(id, {
        id, textContent: "", style: {}, dataset: {}, value: "", listeners,
        classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
        addEventListener: (type, fn) => { listeners[type] = fn; },
        blur() {},
        getContext: () => new Proxy({}, { get: () => () => {} }),
      });
    }
    return elements.get(id);
  };
  const listeners = {};
  let frame = null, now = 0;
  const document = {
    getElementById: el,
    querySelectorAll: () => [],
    documentElement: { dataset: {} },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
  };
  vm.runInNewContext(script, {
    document, window: { devicePixelRatio: 1 }, Math,
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; },
  });
  const tick = (ms = 16) => { now += ms; frame(now); };
  const send = (type, key) => { const e = { key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} }; for (const fn of listeners[type]) fn(e); };
  const press = (key) => { send("keydown", key); send("keyup", key); tick(); };
  tick(); tick();
  return { el, tick, press, msgOff: () => el("msg").classList.contains("off"), live: () => el("live").textContent, text: (id) => el(id).textContent };
}

for (const [name, load] of Object.entries(pages)) {
  test(`${name}: the welcome message, Play, the first arrow and a pause`, () => {
    const p = openPage(load());
    assert.equal(p.msgOff(), false);
    assert.equal(p.text("msgtitle"), "Snake");
    assert.equal(p.text("go"), "Play");
    p.el("go").listeners.click({ currentTarget: p.el("go") });
    p.tick();
    assert.equal(p.msgOff(), true);
    assert.equal(p.live(), "Press an arrow key to start.");
    p.press("ArrowDown");
    p.press(" ");
    assert.equal(p.msgOff(), false);
    assert.equal(p.text("msgtitle"), "Paused");
    p.press(" ");
    assert.equal(p.msgOff(), true);
  });

  test(`${name}: Space on the welcome message starts, a wall ends the game, and the best is announced`, () => {
    const p = openPage(load());
    p.press(" ");
    p.press("ArrowUp"); // from row 2 the wall is two moves away
    for (let i = 0; i < 20; i++) p.tick(16);
    assert.equal(p.text("msgtitle"), "New best: 1");
    assert.equal(p.text("go"), "OK");
    assert.match(p.live(), /New best: 1/);
    p.press("Escape");
    assert.equal(p.text("msgtitle"), "Game over");
    assert.equal(p.text("go"), "Play again");
    p.press("Enter");
    assert.equal(p.msgOff(), true);
  });

  test(`${name}: the speed list offers every mode and changes the mode shown in the HUD`, () => {
    const html = load();
    const list = html.match(/<select id="speed">([\s\S]*?)<\/select>/)[1];
    assert.deepEqual([...list.matchAll(/<option[^>]*>([^<]+)</g)].map((m) => m[1]), ["Easy", "Medium", "Hard", "Impossible", "Rush"]);
    const p = openPage(html);
    const speed = p.el("speed");
    speed.value = "Rush";
    speed.listeners.change();
    p.tick();
    assert.equal(p.text("mode"), "Rush");
  });
}
