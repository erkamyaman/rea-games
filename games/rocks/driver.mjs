// Runs the ORIGINAL "rocks" page (originals/rocks, MIT, vendored unmodified) in headless Chrome and reads its
// state from the live game objects (the page keeps them in globals: Game, KEY_STATUS). Only its inputs are
// replaced: a fake clock (Date, performance.now), a fake requestAnimationFrame that runs only when the driver
// steps it, sound (HTMLMediaElement.play/load do nothing), and Math.random, split in two seeded streams by
// caller: the two cosmetic callers in game.js (the exhaust flicker and the five lines of an explosion) get their
// own generator, every other draw is the gameplay stream and goes to the tape. Any other caller is an error.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPlaywright } from "../../lib/playwright.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ORIGINAL = path.join(here, "../../originals/rocks/index.html");

// Stands in for vector_battle_regular.typeface.js (see openOriginal): printable ASCII, no outlines, 1045 units wide.
const STUB_GLYPHS = Object.fromEntries(Array.from({ length: 95 }, (_, i) => [String.fromCharCode(32 + i), { ha: 1045 }]));
const STUB_FACE = `vector_battle = ${JSON.stringify({ glyphs: STUB_GLYPHS, resolution: 1000 })};`;
export const T0 = 1000000; // the fake clock's start, in ms (the port uses the same)
export const KEYCODES = { space: 32, left: 37, up: 38, right: 39, down: 40, f: 70, g: 71, h: 72, m: 77, p: 80 };
// game.js lines whose Math.random only changes the drawing: the exhaust flicker and Explosion's five lines
export const COSMETIC_LINES = [399, 689];

// runs in the page before any of its scripts
function install({ seed, visualSeed, T0, KEYCODES, COSMETIC_LINES }) {
  const gen = (s) => {
    let a = s >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = a;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  };
  const play = gen(seed), visual = gen(visualSeed);
  const tape = [];
  const callers = {}; // "stream: game.js:line" -> count, to show the split
  Math.random = function () {
    const line = (new Error().stack || "").split("\n")[2] || "";
    const m = line.match(/game\.js:(\d+):/);
    if (!m) throw new Error("Math.random called from outside game.js: " + line.trim());
    const cosmetic = COSMETIC_LINES.includes(Number(m[1]));
    const key = (cosmetic ? "visual" : "play") + ": game.js:" + m[1];
    callers[key] = (callers[key] || 0) + 1;
    if (cosmetic) return visual();
    const v = play();
    tape.push(v);
    return v;
  };

  let t = T0;
  const RealDate = Date;
  const FakeDate = function (...args) { return args.length ? new RealDate(...args) : new RealDate(Math.floor(t)); };
  FakeDate.prototype = RealDate.prototype;
  FakeDate.now = () => Math.floor(t);
  FakeDate.UTC = RealDate.UTC; FakeDate.parse = RealDate.parse;
  window.Date = FakeDate;
  performance.now = () => t - T0;

  // the frame queue: game.js picks requestAnimationFrame when it starts, so this must be in place first
  let queue = [];
  const errors = []; // messages of the errors a frame or a key handler threw, in order
  window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
  window.cancelAnimationFrame = () => {};
  // an error thrown by a key handler (unpausing runs a frame inside the keydown handler) lands here
  // (e.message is the formatted "Uncaught TypeError: ..." line; the exception's own message matches the frame catch below)
  window.addEventListener("error", (e) => { errors.push(String(e.error?.message ?? e.message)); });

  // sound does nothing (SFX is muted by default anyway; this keeps "m" from loading audio)
  HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  HTMLMediaElement.prototype.load = function () {};

  const r = (n) => n; // numbers go out as they are
  const shot = (b) => (b.visible ? [r(b.x), r(b.y), b.time] : null);
  function state() {
    const G = window.Game, s = G.ship, a = G.bigAlien;
    const rocks = [], booms = [];
    for (const sp of G.sprites) {
      if (sp.name === "asteroid") rocks.push([sp.x, sp.y, sp.rot, sp.scale, sp.points[0] === -10 ? 0 : 1, sp.visible ? 1 : 0]);
      else if (sp.name === "explosion") booms.push([sp.x, sp.y, sp.scale]);
    }
    return {
      fsm: G.FSM.state, timer: G.FSM.timer ?? null, score: G.score, lives: G.lives, level: G.totalAsteroids,
      alienAt: G.nextBigAlienTime, loops: queue.length, errors: errors.length,
      ship: { on: s.visible, x: s.x, y: s.y, rot: s.rot, vx: s.vel.x, vy: s.vel.y, cool: s.bulletCounter },
      shots: s.bullets.map(shot),
      alien: { on: a.visible, x: a.x, y: a.y, vx: a.vel.x, vy: a.vel.y, cool: a.bulletCounter },
      alienShots: a.bullets.map(shot),
      rocks, booms,
    };
  }

  window.__rocks = {
    ready: () => !!(window.Game && window.Game.FSM && window.Game.FSM.state === "waiting" && queue.length),
    state,
    // one input: the key events in order (`+key` keydown, `-key` keyup), then the clock moves by dt and every
    // queued frame runs once, in the order it was queued
    step({ dt, keys = [] }) {
      for (const k of keys) {
        const type = k[0] === "+" ? "keydown" : "keyup";
        document.dispatchEvent(new KeyboardEvent(type, { keyCode: KEYCODES[k.slice(1)], bubbles: true, cancelable: true }));
      }
      t += dt;
      const run = queue;
      queue = [];
      for (const cb of run) {
        try { cb(); } catch (e) { errors.push(String(e && e.message)); }
      }
      return state();
    },
    tape: () => tape.slice(),
    callers: () => ({ ...callers }),
    errors: () => errors.slice(),
  };
}

export async function openOriginal({ seed = 1, visualSeed, headless = true } = {}) {
  const { chromium } = loadPlaywright();
  const vSeed = visualSeed ?? ((seed * 7919 + 13) >>> 0);
  let browser;
  try { browser = await chromium.launch({ headless }); }
  catch { browser = await chromium.launch({ headless, channel: "chrome" }); }
  let page, initial;
  try {
    // a new context per case: nothing is kept between pages. The page's own canvas is 780 x 540.
    const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    page = await context.newPage();
    // The page's typeface file (the Vector Battle font) is not vendored: its author lists it as free for personal use
    // only. A stub face stands in, with every printable character as an empty glyph of the font's own advance, so
    // the text code runs as before and draws nothing. Text is not game state; the recorded cases came out the same.
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url.endsWith("/vector_battle_regular.typeface.js")) return route.fulfill({ contentType: "text/javascript", body: STUB_FACE });
      return url.startsWith("file:") ? route.continue() : route.abort();
    });
    await page.addInitScript(install, { seed, visualSeed: vSeed, T0, KEYCODES, COSMETIC_LINES });
    await page.goto(pathToFileURL(ORIGINAL).href, { waitUntil: "load" });
    await page.waitForFunction(() => window.__rocks.ready(), null, { timeout: 10000 });
    const size = await page.evaluate(() => [window.Game.canvasWidth, window.Game.canvasHeight]);
    if (size[0] !== 780 || size[1] !== 540) throw new Error(`canvas is ${size}, the recording assumes 780 x 540`);
    const early = await page.evaluate(() => window.__rocks.errors());
    if (early.length) throw new Error("the original threw while loading: " + early.join(" | "));
    initial = await page.evaluate(() => window.__rocks.state()); // the state the page's start-up leaves
  } catch (e) { await browser.close().catch(() => {}); throw e; }
  return {
    page,
    initial,
    step: (inp) => page.evaluate((i) => window.__rocks.step(i), inp),
    shot: (file) => page.screenshot({ path: file }),
    tape: () => page.evaluate(() => window.__rocks.tape()),
    callers: () => page.evaluate(() => window.__rocks.callers()),
    errors: () => page.evaluate(() => window.__rocks.errors()),
    close: () => browser.close(),
  };
}
