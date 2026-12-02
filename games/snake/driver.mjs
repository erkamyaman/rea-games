// Runs the ORIGINAL snake page (originals/snake/src/index.html, MIT, vendored unmodified) in headless Chrome and
// reads its state from the live game objects. Only its inputs are replaced: a fake clock (Date, performance.now,
// setTimeout, setInterval and their clear functions) and a seeded Math.random whose every value goes to a tape. The
// page keeps its snake in a local variable, so the driver remembers it when the page makes it: SNAKE.Snake is
// wrapped to note `this`, and then runs unchanged. Keys are real key presses (Playwright's keyboard), so they go
// to whatever has focus, as a person's would. The page is pinned to a desktop: no touch, a fine pointer, one
// window size per case, and every request that is not a local file is blocked.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPlaywright } from "../../lib/playwright.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ORIGINAL = path.join(here, "../../originals/snake/src/index.html");
export const T0 = 1000000; // the fake clock's start, in ms (the port uses the same)
// the keys a case may press, as Playwright names them
export const KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d", "Space", "Enter", "Escape", "x"];
export const MODES = ["Easy", "Medium", "Hard", "Impossible", "Rush"];

// runs in the page before any of its scripts
function install({ seed, T0 }) {
  let t = T0;
  const tape = [];
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    const v = ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    tape.push(v);
    return v;
  };
  const RealDate = Date;
  const FakeDate = function (...args) { return args.length ? new RealDate(...args) : new RealDate(Math.floor(t)); };
  FakeDate.prototype = RealDate.prototype;
  FakeDate.now = () => Math.floor(t);
  FakeDate.UTC = RealDate.UTC; FakeDate.parse = RealDate.parse;
  window.Date = FakeDate;
  performance.now = () => t - T0;

  // timers: one queue, ordered by due time, then by the order they were (re)scheduled
  const timers = new Map();
  let nextId = 1, seq = 0;
  const add = (fn, d, args, repeat) => {
    const id = nextId++;
    const delay = repeat ? Math.max(1, Number(d) || 1) : Number(d) || 0;
    timers.set(id, { id, due: t + delay, fn, args, every: repeat ? delay : null, seq: seq++ });
    return id;
  };
  window.setTimeout = (fn, d, ...args) => add(fn, d, args, false);
  window.setInterval = (fn, d, ...args) => add(fn, d, args, true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };

  // move the clock by ms. On time: each timer fires at its due time (the clock jumps there first), in due order.
  // Late (the page was busy): the clock jumps to the end first and every timer that came due fires once, in due order.
  function advance(ms, late) {
    const target = t + ms;
    if (late) t = target;
    for (;;) {
      let best = null;
      for (const x of timers.values()) if (x.due <= target && (!best || x.due < best.due || (x.due === best.due && x.seq < best.seq))) best = x;
      if (!best) break;
      if (best.due > t) t = best.due;
      if (best.every === null) timers.delete(best.id); else { best.due = t + best.every; best.seq = seq++; }
      best.fn(...best.args);
    }
    t = target;
  }

  // remember the snake when the page makes it (snake.js assigns SNAKE.Snake once, if it is not set yet)
  let SnakeDef;
  const ns = {};
  Object.defineProperty(ns, "Snake", {
    configurable: true, enumerable: true,
    get: () => SnakeDef,
    set: (v) => {
      SnakeDef = function (...args) { window.__snake = this; return v.apply(this, args); };
    },
  });
  window.SNAKE = ns;

  const shown = (el) => !!el && getComputedStyle(el).display !== "none";
  const px = (s) => Math.round(parseFloat(s) / 20);
  const num = (el) => Number(el.textContent.replace(/^[^:]*:\s*/, ""));
  window.__snakeGame = {
    ready: () => !!(window.__snake && typeof mySnakeBoard === "object" && document.getElementById("snake-food-0")),
    coarse: () => window.matchMedia("(pointer: coarse)").matches,
    state() {
      const b = mySnakeBoard, s = window.__snake, g = b.grid;
      const body = [];
      let n = s.snakeHead;
      do { body.push([n.row, n.col]); n = n.next; } while (n !== s.snakeHead && body.length <= 100000);
      const food = document.getElementById("snake-food-0");
      const rows = [];
      for (let r = 1; r < g.length - 1; r++) {
        let line = "";
        for (let c = 1; c < g[r].length - 1; c++) line += g[r][c] === 0 ? "." : g[r][c] === 1 ? "#" : g[r][c] === -1 ? "*" : "?";
        rows.push(line);
      }
      const dialog = shown(document.getElementById("sbWelcome0")) ? "welcome"
        : shown(document.getElementById("sbTryAgain0")) ? "died"
        : shown(document.getElementById("sbWin0")) ? "won" : null;
      const alertEl = document.querySelector(".snake-dos-alert-message");
      const f = document.activeElement;
      const focus = !f || f === document.body ? "body" : f.id === "game-area" ? "area"
        : f.closest && f.closest(".snake-dos-alert") ? "ok" : f.tagName.toLowerCase() + (f.id ? "#" + f.id : "");
      const panels = document.querySelectorAll("#game-area > .snake-panel-component");
      const sel = document.getElementById("selectMode");
      const hs = localStorage.getItem("jsSnakeHighScore");
      return {
        board: b.getBoardState(), paused: b.getPaused(), speed: b.getSpeed(), mode: sel.options[sel.selectedIndex].text,
        length: s.snakeLength, body,
        food: [px(food.style.top), px(food.style.left)],
        grid: rows,
        dialog, alert: alertEl ? alertEl.textContent : null, focus,
        shown: [num(panels[1]), num(panels[2])], // the "Length" and "Highscore" labels
        best: hs === null ? null : Number(hs),
        timers: [...timers.values()].map((x) => x.due - T0).sort((p, q) => p - q),
      };
    },
    // the part of one input that is not a key: a choice in the mode list, or a click on a dialog's button
    act({ mode, click }) {
      if (mode !== undefined) {
        const sel = document.getElementById("selectMode");
        const i = [...sel.options].findIndex((o) => o.text === mode);
        if (i < 0) throw new Error("no mode " + mode);
        sel.selectedIndex = i;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (click !== undefined) {
        const sel = { play: "#sbWelcome0 > button", again: "#sbTryAgain0 > button, #sbWin0 > button", ok: ".snake-dos-alert > button" }[click];
        if (!sel) throw new Error("no button " + click);
        const btns = [...document.querySelectorAll(sel)].filter((x) => x.offsetParent !== null);
        if (btns.length !== 1) throw new Error(`click ${click}: ${btns.length} visible buttons`);
        btns[0].click();
      }
    },
    advance,
    tape: () => tape.slice(),
  };
}

// scale: device pixels per CSS pixel, for sharper screenshots (the page sees the same window size either way)
export async function openOriginal({ seed = 1, viewport = { width: 800, height: 600 }, scale = 1, headless = true } = {}) {
  const { chromium } = loadPlaywright();
  let browser;
  try { browser = await chromium.launch({ headless }); }
  catch { browser = await chromium.launch({ headless, channel: "chrome" }); }
  let page, initial;
  const errors = [];
  const check = () => { if (errors.length) throw new Error("the original threw: " + errors.join(" | ")); };
  try {
    // a new context per case: nothing is kept between pages (the high score lives in localStorage)
    const context = await browser.newContext({ viewport, deviceScaleFactor: scale, isMobile: false, hasTouch: false });
    // only local files load: no analytics or any other request can reach the page
    await context.route(/^(?!file:)/, (route) => route.abort());
    page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(install, { seed, T0 });
    await page.goto(pathToFileURL(ORIGINAL).href, { waitUntil: "load" });
    await page.waitForFunction(() => window.__snakeGame.ready(), null, { timeout: 10000 });
    check();
    if (await page.evaluate(() => window.__snakeGame.coarse())) throw new Error("the page sees a touch pointer; the recording is pinned to a desktop");
    initial = await page.evaluate(() => window.__snakeGame.state()); // the state the page's start-up leaves
  } catch (e) { await browser.close().catch(() => {}); throw e; }
  const key = (k) => (k === "Space" ? " " : k);
  return {
    page,
    initial,
    // one input: a mode choice and a click (if any), the key events in order (`+key` down, `-key` up), then the clock
    async step(inp) {
      const { dt, keys = [], late = false, mode, click } = inp;
      if (mode !== undefined || click !== undefined) await page.evaluate((a) => window.__snakeGame.act(a), { mode, click });
      for (const k of keys) {
        const name = k.slice(1);
        if (!KEYS.includes(name)) throw new Error("no key " + name);
        if (k[0] === "+") await page.keyboard.down(key(name)); else await page.keyboard.up(key(name));
      }
      const s = await page.evaluate(([d, l]) => { window.__snakeGame.advance(d, l); return window.__snakeGame.state(); }, [dt, late]);
      check();
      return s;
    },
    shot: (file) => page.screenshot({ path: file }),
    tape: () => page.evaluate(() => window.__snakeGame.tape()),
    close: () => browser.close(),
  };
}
