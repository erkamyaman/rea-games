import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleHtml } from "../scripts/bundle.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = path.join(root, "games/bricks/ports/web/index.html");
const pages = {
  "games/bricks/ports/web/index.html": () => bundleHtml(fs.readFileSync(source, "utf8"), source),
  "docs/play/bricks.html": () => fs.readFileSync(path.join(root, "docs/play/bricks.html"), "utf8"),
};

function openPage(html, store = {}) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1])
    .find((part) => part.includes("new Bricks"));
  assert.ok(script, "Bricks page script");
  const context = new Proxy({}, { get: () => () => {} });
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, {
      textContent: "", style: {}, classList: { toggle() {} },
      addEventListener(type, fn) { (this.on ??= {})[type] = fn; },
    });
    return elements.get(id);
  };
  const captured = new Set();
  Object.assign(element("c"), { setPointerCapture: (id) => captured.add(id), hasPointerCapture: (id) => captured.has(id), width: 448, height: 378, getContext: () => context, getBoundingClientRect: () => ({ left: 0, top: 0, width: 448, height: 378 }) });
  const listeners = {};
  let frame, now = 0;
  // the page keeps its game to itself; the tests read it through `seen.game`
  const seen = {};
  vm.runInNewContext(script.replace("const game = new Bricks(", "const game = seen.game = new Bricks("), {
    document: {
      getElementById: element,
      documentElement: { dataset: {} },
      addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    },
    window: { devicePixelRatio: 1, confirm: () => true, addEventListener() {} },
    Math: Object.assign(Object.create(Math), { random: () => 0.5 }),
    seen,
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frame = fn; },
  });
  const tick = () => { now += 16; frame(now); };
  const key = (type, value) => {
    const event = { key: value, target: { tagName: "BODY" }, repeat: false, preventDefault() {} };
    for (const handler of listeners[type]) handler(event);
  };
  // one key event of either kind; returns whether the page blocked the browser's own handling of it
  const send = (type, value, mods = {}) => {
    const event = { key: value, target: { tagName: "BODY" }, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods, defaultPrevented: false };
    event.preventDefault = () => { event.defaultPrevented = true; };
    for (const handler of listeners[type]) handler(event);
    return event.defaultPrevented;
  };
  tick();
  // a pointer event on the court
  const pointer = (type, clientX, extra = {}) => element("c").on[type]?.({ clientX, clientY: 100, pointerId: 1, pointerType: "touch", buttons: 1, ...extra });
  return { tick, key, send, pointer, loseCapture: (id) => captured.delete(id), game: seen.game, text: (id) => element(id).textContent };
}

for (const [name, read] of Object.entries(pages)) {
  test(`${name}: announces the menu, current score, and the final score after losing`, () => {
    const html = read();
    const liveElement = html.match(/<p\b[^>]*\bid="live"[^>]*>/)?.[0];
    assert.ok(liveElement, "the page has a live-region element");
    assert.match(liveElement, /\baria-live="polite"/);
    const page = openPage(html);
    assert.equal(page.text("live"), "Bricks. Level 1 of 6. Press Space or tap to play");

    page.key("keydown", " ");
    page.key("keyup", " ");
    page.tick();
    assert.equal(page.text("live"), "Score 0, 3 balls, level 1");

    // Leave the paddle at the left wall while the three balls play out.
    page.key("keydown", "ArrowLeft");
    let lastRunning = page.text("live");
    for (let i = 0; i < 6000 && page.text("msgtitle") !== "Game over"; i++) {
      lastRunning = page.text("live");
      page.tick();
    }
    assert.equal(page.text("msgtitle"), "Game over");
    const score = /^Score (\d+), 1 balls, level 1$/.exec(lastRunning)?.[1];
    assert.ok(score, "the game was still announcing the score on the last ball");
    assert.equal(page.text("live"), `Game over. ${score} points. Level 1 of 6. Press Space or tap to play`);
  });

  test(`${name}: Ctrl, Cmd and Alt shortcuts are left to the browser (issue #227)`, () => {
    const page = openPage(read());
    for (const mod of ["ctrlKey", "metaKey", "altKey"]) {
      for (const k of ["ArrowLeft", "ArrowRight", "a", "d", " ", "Enter", "Escape", "ArrowUp", "ArrowDown"]) {
        assert.equal(page.send("keydown", k, { [mod]: true }), false, `${mod}+${k} keydown should not be blocked`);
      }
    }
    assert.equal(page.game.state, "menu", "a modified Space did not start the game");
    assert.equal(page.game.level, 0, "a modified ArrowUp did not change the level");
    assert.equal(page.game.paddle.dl, 0);
    assert.equal(page.game.paddle.dr, 0);
    // plain keys still play: Space starts, ArrowRight moves the paddle right
    assert.equal(page.send("keydown", " "), true);
    assert.equal(page.send("keyup", " "), true);
    page.tick();
    assert.equal(page.game.state, "game");
    const x0 = page.game.paddle.x;
    assert.equal(page.send("keydown", "ArrowRight"), true);
    assert.equal(page.game.paddle.dr, 1);
    for (let i = 0; i < 10; i++) page.tick();
    assert.ok(page.game.paddle.x > x0, "the paddle moved right while held");
    // Ctrl+D (bookmark) while playing does not move the paddle or block the browser
    assert.equal(page.send("keydown", "d", { ctrlKey: true }), false);
    assert.equal(page.game.paddle.dr, 1, "Ctrl+D did not change the held key");
    // a key let go while Ctrl is down still stops the paddle
    assert.equal(page.send("keyup", "ArrowRight", { ctrlKey: true }), false);
    assert.equal(page.game.paddle.dr, 0);
    const x1 = page.game.paddle.x;
    for (let i = 0; i < 10; i++) page.tick();
    assert.equal(page.game.paddle.x, x1, "the paddle stopped after the modified keyup");
    // Ctrl+A (select all) does not move the paddle left either
    assert.equal(page.send("keydown", "a", { ctrlKey: true }), false);
    assert.equal(page.game.paddle.dl, 0);
    // plain A still moves it left
    assert.equal(page.send("keydown", "a"), true);
    assert.equal(page.game.paddle.dl, 1);
    for (let i = 0; i < 10; i++) page.tick();
    assert.ok(page.game.paddle.x < x1, "the paddle moved left while A was held");
    page.send("keyup", "a");
    assert.equal(page.game.paddle.dl, 0);
  });

  test(`${name}: a modified Space or Enter on a focused button does not start the game (CodeRabbit on #239)`, () => {
    const page = openPage(read());
    const button = { tagName: "BUTTON" };
    // Ctrl+Space on a focused level button: the keydown must still record
    // button ownership, so the keyup is swallowed instead of reaching keyUp
    assert.equal(page.send("keydown", " ", { ctrlKey: true, target: button }), false, "Ctrl+Space keydown on a button is not blocked");
    assert.equal(page.send("keyup", " ", { ctrlKey: true, target: button }), false);
    page.tick();
    assert.equal(page.game.state, "menu", "releasing Ctrl+Space on a level button did not start the game");
    // same for Cmd+Enter on a focused button
    assert.equal(page.send("keydown", "Enter", { metaKey: true, target: button }), false);
    assert.equal(page.send("keyup", "Enter", { metaKey: true, target: button }), false);
    page.tick();
    assert.equal(page.game.state, "menu", "releasing Cmd+Enter on a level button did not start the game");
    // and a plain Space on a focused button still belongs to the button, not the game
    assert.equal(page.send("keydown", " ", { target: button }), false);
    assert.equal(page.send("keyup", " ", { target: button }), false);
    page.tick();
    assert.equal(page.game.state, "menu", "releasing Space on a level button did not start the game");
  });

  test(`${name}: dragging the paddle during the countdown does not launch the ball (issue #293)`, () => {
    const page = openPage(read());
    page.key("keydown", " ");
    page.key("keyup", " ");
    page.tick();
    assert.equal(page.game.state, "game");
    assert.equal(page.game.ball.moving, false);
    page.pointer("pointerdown", 200);
    page.pointer("pointermove", 260);
    page.pointer("pointermove", 320);
    page.pointer("pointerup", 320);
    assert.equal(page.game.ball.moving, false, "a drag left the ball on the paddle");
    assert.equal(page.game.ball.label, "ready...", "the countdown is still running");
  });

  const started = (page) => {
    page.key("keydown", " ");
    page.key("keyup", " ");
    page.tick();
    assert.equal(page.game.ball.moving, false);
  };

  test(`${name}: a vertical-only drag does not launch the ball (CodeRabbit on #301)`, () => {
    const page = openPage(read());
    started(page);
    page.pointer("pointerdown", 200);
    page.pointer("pointermove", 200, { clientY: 140 });
    page.pointer("pointerup", 200, { clientY: 140 });
    assert.equal(page.game.ball.moving, false);
  });

  test(`${name}: a second pointer touching makes the first pointer's lift not launch (CodeRabbit on #301)`, () => {
    const page = openPage(read());
    started(page);
    page.pointer("pointerdown", 200);
    page.pointer("pointerdown", 300, { pointerId: 2 });
    page.pointer("pointerup", 300, { pointerId: 2 });
    page.pointer("pointerup", 200);
    assert.equal(page.game.ball.moving, false);
  });

  test(`${name}: a press whose release was lost (capture gone, no up/cancel) does not block the next tap`, () => {
    const page = openPage(read());
    started(page);
    page.pointer("pointerdown", 200);
    page.loseCapture(1);
    page.pointer("pointerdown", 200, { pointerId: 2 });
    page.pointer("pointerup", 200, { pointerId: 2 });
    assert.equal(page.game.ball.moving, true, "the fresh tap launched");
  });

  test(`${name}: only the active pointer moves the paddle`, () => {
    const page = openPage(read());
    started(page);
    page.pointer("pointerdown", 200);
    page.pointer("pointermove", 200);
    const x = page.game.paddle.x;
    page.pointer("pointermove", 400, { pointerId: 2 });
    assert.equal(page.game.paddle.x, x);
  });

  for (const lost of ["pointercancel", "lostpointercapture"]) {
    test(`${name}: ${lost} clears the press, so a later release does not launch (CodeRabbit on #301)`, () => {
      const page = openPage(read());
      started(page);
      page.pointer("pointerdown", 200);
      page.pointer(lost, 200);
      page.pointer("pointerup", 200);
      assert.equal(page.game.ball.moving, false);
    });
  }

  test(`${name}: a tap on the court launches the ball`, () => {
    const page = openPage(read());
    page.key("keydown", " ");
    page.key("keyup", " ");
    page.tick();
    page.pointer("pointerdown", 200);
    assert.equal(page.game.ball.moving, false, "the press alone does not launch");
    page.pointer("pointerup", 200);
    assert.equal(page.game.ball.moving, true);
  });

  test(`${name}: ignores a stored best that is not a score`, () => {
    for (const [stored, shown] of [["1500", "1500"], ["abc", "1000"], ["-5", "1000"], ["Infinity", "1000"], ["1e999", "1000"], ["1234.7", "1234"], ["", "1000"]]) {
      const page = openPage(read(), { "bricks-best": stored });
      assert.equal(page.text("best"), shown, JSON.stringify(stored));
      assert.equal(page.game.highscore, Number(shown), JSON.stringify(stored));
    }
  });
}
