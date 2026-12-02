// Runs the ORIGINAL cruel mine game (originals/cruel-mines, MIT, vendored unmodified) in headless Chrome and
// reads its state from the live `game` object. Only its inputs are replaced: a fake clock (Date, performance.now,
// setTimeout, clearTimeout), and a seeded Math.random whose every value goes to a tape. After the page has
// loaded, the four Solver methods that return a mine layout are wrapped: each wrapper calls the original
// method with the same arguments, returns the same object, and writes down which question was asked and
// which boundary cells the returned layout holds mines in (the `shapes` tape). Nothing else is changed.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadPlaywright } from "../../lib/playwright.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ORIGINAL = path.join(here, "../../originals/cruel-mines/index.html");
export const T0 = 1000000; // the fake clock's start, in ms

// runs in the page before any of its scripts
function install({ seed, T0, clockDrift }) {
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
  // `clockDrift` (ms) moves the clock forward on every read: used once to show the clock cannot change play
  const RealDate = Date;
  const read = () => { const v = Math.floor(t); t += clockDrift; return v; };
  const FakeDate = function (...args) { return args.length ? new RealDate(...args) : new RealDate(read()); };
  FakeDate.prototype = RealDate.prototype;
  FakeDate.now = read;
  FakeDate.UTC = RealDate.UTC; FakeDate.parse = RealDate.parse;
  window.Date = FakeDate;
  performance.now = () => t - T0;

  const timers = new Map();
  let nextId = 1, seq = 0;
  window.setTimeout = (fn, d, ...args) => { const id = nextId++; timers.set(id, { id, due: t + (Number(d) || 0), fn, args, seq: seq++ }); return id; };
  window.clearTimeout = (id) => { timers.delete(id); };
  function advance(ms) {
    const target = t + ms;
    for (;;) {
      let best = null;
      for (const x of timers.values()) if (x.due <= target && (!best || x.due < best.due || (x.due === best.due && x.seq < best.seq))) best = x;
      if (!best) break;
      if (best.due > t) t = best.due;
      timers.delete(best.id);
      best.fn(...best.args);
    }
    t = target;
  }

  const shapes = [];
  let asked = [];
  const ASKS = { anySafeShape: "safe", anyDangerousShape: "mine", anyShapeWithOneEmpty: "outsideEmpty", anyShapeWithRemaining: "outsideMine" };
  function wrapSolver() {
    for (const [name, ask] of Object.entries(ASKS)) {
      const orig = Solver.prototype[name];
      Solver.prototype[name] = function (...args) {
        const shape = orig.apply(this, args);
        const mines = [];
        if (shape) shape.mines.forEach((m, i) => { if (m) mines.push(this.map.boundary[i].slice()); });
        mines.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
        shapes.push({ ask, mines, found: !!shape });
        asked.push(ask);
        return shape;
      };
    }
  }

  const rows = (h, w, f) => { const out = []; for (let y = 0; y < h; y++) { let s = ""; for (let x = 0; x < w; x++) s += f(x, y); out.push(s); } return out; };
  const HINT = { SAFE: "S", MINE: "M", UNKNOWN: "U" };
  function state() {
    const g = game;
    const hintEl = document.getElementById("hint");
    return {
      w: g.width, h: g.height, mines: g.numMines,
      state: g.state,
      status: g.stateElement.textContent,
      labels: rows(g.height, g.width, (x, y) => (g.map.labels[y][x] === null ? "." : String(g.map.labels[y][x]))),
      flags: rows(g.height, g.width, (x, y) => (g.flags[y][x] ? "F" : g.unsure[y][x] ? "?" : ".")),
      hints: rows(g.height, g.width, (x, y) => (g.hints[y][x] === null ? "." : HINT[g.hints[y][x]])),
      mineMap: g.mineGrid ? rows(g.height, g.width, (x, y) => (g.mineGrid[y][x] ? "*" : ".")) : null,
      death: g.state === "DEAD" ? [g.deathX, g.deathY] : null,
      canUndo: !document.getElementById("undo").disabled,
      hint: hintEl.classList.contains("hidden") ? null : hintEl.textContent,
      asked,
    };
  }

  const cell = (x, y) => game.cells[y][x];
  const mouse = (el, type, button) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons: 1 << [0, 2, 1][button] }));
  // one press: down and up (the long-press helper the page loads starts a timer on mousedown and drops it on mouseup)
  const press = (el, button) => { mouse(el, "mousedown", button); mouse(el, "mouseup", button); };

  window.__cm = {
    ready: () => typeof game !== "undefined" && !!game && !!game.cells,
    wrapSolver,
    state,
    // one input: the action, then the clock moves by dt
    step({ dt, action }) {
      asked = [];
      if (action) {
        const { type, x, y } = action;
        if (type === "reveal") { const el = cell(x, y); press(el, 0); mouse(el, "click", 0); }
        else if (type === "flag") { const el = cell(x, y); press(el, 2); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })); }
        else if (type === "chord") press(cell(x, y), 1);
        else if (type === "undo") document.getElementById("undo").click();
        else if (type === "hint") document.querySelector('button[onclick="hint()"]').click();
        else if (type === "new") {
          // typed into the three fields (a change event each, as when a person leaves a field), then "New game"
          for (const [id, v] of [["width", action.w], ["height", action.h], ["numMines", action.mines]]) {
            const el = document.getElementById(id);
            el.value = String(v);
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }
          document.querySelector("#form button").click();
        } else throw new Error("unknown action " + type);
      }
      advance(dt);
      return state();
    },
    tape: () => tape.slice(),
    shapes: () => shapes.slice(),
  };
}

async function launch(headless) {
  const { chromium } = loadPlaywright();
  try { return await chromium.launch({ headless }); }
  catch { return await chromium.launch({ headless, channel: "chrome" }); }
}

export async function openOriginal({ seed = 1, headless = true, clockDrift = 0 } = {}) {
  const browser = await launch(headless);
  let page, initial;
  const errors = [];
  const check = () => { if (errors.length) throw new Error("the original threw: " + errors.join(" | ")); };
  try {
    page = await (await browser.newContext({ viewport: { width: 1200, height: 1000 } })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(install, { seed, T0, clockDrift });
    await page.goto(pathToFileURL(ORIGINAL).href, { waitUntil: "load" });
    await page.waitForFunction(() => window.__cm.ready(), null, { timeout: 10000 });
    const loaded = await page.evaluate(() => { window.__cm.wrapSolver(); return { tape: window.__cm.tape().length, state: window.__cm.state() }; });
    // nothing at start-up draws a random number, so the tape holds only the game's own draws
    if (loaded.tape !== 0) throw new Error(`the page drew ${loaded.tape} random numbers while loading`);
    initial = loaded.state;
    check();
  } catch (e) { await browser.close().catch(() => {}); throw e; }
  return {
    page,
    initial,
    step: async (inp) => { const s = await page.evaluate((i) => window.__cm.step(i), inp); check(); return s; },
    shot: (file) => page.screenshot({ path: file }),
    tape: () => page.evaluate(() => window.__cm.tape()),
    shapes: () => page.evaluate(() => window.__cm.shapes()),
    close: () => browser.close(),
  };
}
