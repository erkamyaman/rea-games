// Records the ORIGINAL snake page (originals/snake, MIT) into replayable cases.
// The page runs unmodified in headless Chrome (driver.mjs). A case is the seeded random numbers it drew (tape), the
// window size (viewport), the inputs fed to it ({dt, keys?, mode?, click?, late?} per step) and the state it was in
// (one object per step, the first being the state right after load). Inputs come from scripted players and bots
// that look only at the previous step's state, the way a person looks at the screen, so they react to the game.
// Every number in a trace comes from the original.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../../lib/rng.mjs";
import { pickCases, stageCases } from "../../lib/stage.mjs";
import { openOriginal, T0 } from "./driver.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DT = 1000 / 60; // 16.666666666666668
const DTS = [8, DT, 20, 33, 50, 75, 100];

const pick = (r, a) => a[Math.floor(r() * a.length)];
const between = (r, [lo, hi]) => lo + Math.floor(r() * (hi - lo + 1));

// directions as the bots know them: [row step, col step], and the keys that ask for each
const DIRS = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };
const OPP = { up: "down", down: "up", left: "right", right: "left" };
const ARROW = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" };
const WASD = { up: "w", down: "s", left: "a", right: "d" };

// the board as a bot sees it: rows of "." (free), "#" (snake) and "*" (food), walls all round
const size = (obs) => [obs.grid.length, obs.grid[0].length];
const open = (obs, [r, c]) => r >= 1 && c >= 1 && r <= obs.grid.length && c <= obs.grid[0].length && obs.grid[r - 1][c - 1] !== "#";
const add = ([r, c], d) => [r + DIRS[d][0], c + DIRS[d][1]];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
function findFood(obs) {
  for (let r = 0; r < obs.grid.length; r++) { const c = obs.grid[r].indexOf("*"); if (c >= 0) return [r + 1, c + 1]; }
  return null;
}
// the first step of a shortest path from the head to the food (never straight back), or null
function towardFood(obs, head, back = null) {
  const food = findFood(obs);
  if (!food) return null;
  const [R, C] = size(obs);
  const seen = new Map([[head[0] * 1000 + head[1], null]]);
  const queue = [head];
  while (queue.length) {
    const p = queue.shift();
    if (same(p, food)) {
      let k = p[0] * 1000 + p[1], first = null;
      while (seen.get(k)) { first = seen.get(k); k = first.from; }
      return first ? first.d : null;
    }
    for (const d of Object.keys(DIRS)) {
      const q = add(p, d);
      const k = q[0] * 1000 + q[1];
      if (q[0] < 1 || q[1] < 1 || q[0] > R || q[1] > C || seen.has(k) || !open(obs, q) || (p === head && d === back)) continue;
      seen.set(k, { from: p[0] * 1000 + p[1], d });
      queue.push(q);
    }
  }
  return null;
}
// how many cells can be reached from p (a rough "room to live" measure)
function room(obs, p, limit = 200) {
  if (!open(obs, p)) return 0;
  const seen = new Set([p[0] * 1000 + p[1]]);
  const queue = [p];
  while (queue.length && seen.size < limit) {
    const q = queue.shift();
    for (const d of Object.keys(DIRS)) {
      const n = add(q, d), k = n[0] * 1000 + n[1];
      if (!seen.has(k) && open(obs, n)) { seen.add(k); queue.push(n); }
    }
  }
  return seen.size;
}

// a cycle through every free cell (rows zig-zag, column 1 is the way back up), as next-direction per cell; it
// needs an even number of rows (or of columns, then it runs transposed)
function hamiltonian(R, C) {
  const T = R % 2 !== 0;
  const [rr, cc] = T ? [C, R] : [R, C];
  if (rr % 2 !== 0) throw new Error(`no simple cycle on ${R} x ${C}`);
  const next = new Map();
  const put = (r, c, d) => {
    const flip = { up: "left", left: "up", down: "right", right: "down" };
    if (T) next.set(c * 1000 + r, flip[d]); else next.set(r * 1000 + c, d);
  };
  for (let c = 1; c < cc; c++) put(1, c, "right");
  put(1, cc, "down");
  for (let r = 2; r <= rr; r++) {
    const left = r % 2 === 0;
    for (let c = 2; c <= cc; c++) {
      if (left) put(r, c, c === 2 ? (r === rr ? "left" : "down") : "left");
      else put(r, c, c === cc ? "down" : "right");
    }
  }
  for (let r = 2; r <= rr; r++) put(r, 1, "up");
  return next;
}

// ---- the player: one bot for every case, set up by options. It looks at the state after the previous step.
//   brains  how it steers, per game (the last one repeats): "greedy" (shortest way to the food, else the roomiest
//           cell), "cycle" (a cycle through every cell: it wins), "ladder" (eats one more meal each game, then runs
//           into a wall), "wander" (random turns)
function player(o) {
  const {
    r, frames, dt = DT, dtMix = false, dts = DTS, stall = 0, keys = "arrows", brains = ["greedy"], mistake = 0.01,
    start = ["Space", "Enter", "click"], close = ["Space", "Enter", "Escape", "click"], wait = [4, 30], modes = null,
    modeP = 0, pause = 0, pauseLen = [3, 40], spam = 0, stray = 0, split = 0, games = Infinity, extra = null,
  } = o;
  let w = -1, game = 0, held = [], modeDone = false, cycle = null, meals = 0, lastLen = 1;
  let heading = null, prevHead = null, pressedAt = null, pressedDir = null, pausing = 0;
  const keyOf = (d) => (keys === "wasd" ? WASD[d] : keys === "mixed" ? (r() < 0.5 ? WASD[d] : ARROW[d]) : ARROW[d]);
  const press = (k) => {
    if (split && r() < split) { held.push("-" + k); return ["+" + k]; }
    return ["+" + k, "-" + k];
  };
  return (obs, i) => {
    if (i >= frames) return null;
    let d = dtMix ? pick(r, dts) : dt, late = false;
    if (stall && r() < stall) { d = 40 + Math.floor(r() * 460); late = true; }
    const ks = held; held = [];
    const out = (more = [], other = {}) => {
      const inp = { dt: d, ...other, keys: [...ks, ...more] };
      if (!inp.keys.length) delete inp.keys;
      if (late) inp.late = true;
      return inp;
    };
    if (extra) { const e = extra(obs, i, r); if (e) return out(e.keys ?? [], e.other ?? {}); }
    const head = obs.body[0];
    if (prevHead && !same(head, prevHead)) {
      const dr = Math.sign(head[0] - prevHead[0]), dc = Math.sign(head[1] - prevHead[1]);
      heading = Object.keys(DIRS).find((k) => DIRS[k][0] === dr && DIRS[k][1] === dc) ?? heading;
    }
    prevHead = head;
    if (obs.length < lastLen) meals = 0;
    if (obs.length > lastLen) meals += (obs.length - lastLen) / 5;
    lastLen = obs.length;
    // the high score message
    if (obs.alert !== null) {
      if (w < 0) w = between(r, wait);
      if (w-- > 0) return out();
      w = -1;
      const how = pick(r, close);
      return how === "click" ? out([], { click: "ok" }) : out(press(how));
    }
    // the welcome, "you died" and "you win" dialogs
    if (obs.dialog !== null) {
      if (game >= games) return out();
      if (modes && !modeDone && r() < modeP) { modeDone = true; return out([], { mode: pick(r, modes) }); }
      if (w < 0) w = between(r, wait);
      if (w-- > 0) return out();
      w = -1;
      // after a mode change on the welcome dialog the keys go to the board, which ignores them: a person clicks
      const how = obs.dialog === "welcome" && obs.focus === "area" && r() < 0.6 ? "click" : pick(r, start);
      return how === "click" ? out([], { click: obs.dialog === "welcome" ? "play" : "again" }) : out(press(how));
    }
    const brainOf = () => brains[Math.min(Math.max(game - 1, 0), brains.length - 1)];
    let brain = brainOf();
    // ready: the first arrow starts the game
    if (obs.board === 1) {
      if (w < 0) w = between(r, [1, 12]);
      if (w-- > 0) return out();
      w = -1;
      game++; meals = 0; heading = null; pressedAt = null; brain = brainOf();
      if (brain === "cycle") cycle = hamiltonian(...size(obs));
      const first = brain === "cycle" ? cycle.get(head[0] * 1000 + head[1]) : towardFood(obs, head) ?? pick(r, Object.keys(DIRS));
      pressedAt = head; pressedDir = first;
      return out(press(keyOf(first)));
    }
    if (obs.board !== 2) return out();
    if (obs.paused) {
      if (modes && !modeDone && r() < modeP) { modeDone = true; return out([], { mode: pick(r, modes) }); }
      if (stray && r() < stray) return out(press(keyOf(pick(r, Object.keys(DIRS)))));
      if (pausing-- > 0) return out();
      return out(press("Space"));
    }
    modeDone = false;
    if (pause && r() < pause) { pausing = between(r, pauseLen); return out(press("Space")); }
    if (stray && r() < stray) return out(press(pick(r, ["x", "Escape", "Enter"])));
    // steer
    let want;
    if (brain === "cycle") want = cycle.get(head[0] * 1000 + head[1]);
    else if (brain === "ladder" && meals >= game) want = heading ?? "up";
    else if (brain === "wander") want = r() < 0.15 ? pick(r, Object.keys(DIRS)) : heading;
    else {
      want = towardFood(obs, head, heading && OPP[heading]);
      if (!want || r() < 0.02) {
        let best = -1;
        for (const k of Object.keys(DIRS)) { if (k === OPP[heading]) continue; const s = room(obs, add(head, k)); if (s > best) { best = s; want = k; } }
      }
    }
    if (brain !== "cycle" && mistake && r() < mistake) want = pick(r, Object.keys(DIRS));
    const more = [];
    if (spam && r() < spam) for (let n = between(r, [1, 2]); n > 0; n--) more.push(...press(keyOf(pick(r, Object.keys(DIRS)))));
    if (want && want !== heading && !(pressedAt && same(pressedAt, head) && pressedDir === want)) {
      pressedAt = head; pressedDir = want;
      more.push(...press(keyOf(want)));
    }
    return out(more);
  };
}

// ---- coverage read off a recorded trace (independent of any port)
const inWall = (s) => { const [R, C] = [s.grid.length, s.grid[0].length], [r, c] = s.body[0]; return r < 1 || c < 1 || r > R || c > C; };
export function analyze(trace, inputs) {
  const c = {
    steps: inputs.length, games: 0, meals: 0, deathsWall: 0, deathsSelf: 0, wins: 0, wonDialogs: 0, maxLength: 1, minSpeed: Infinity,
    alerts: 0, closedBy: {}, enterRestart: 0, stuckWelcome: 0, pauses: 0, modeChanges: 0, foodLost: 0, multiKeySteps: 0,
    lateSteps: 0, noFocusKeys: 0, endedNoMessage: 0,
  };
  if (!trace[0].grid.some((row) => row.includes("*"))) c.foodLost++;
  for (let f = 1; f < trace.length; f++) {
    const p = trace[f - 1], s = trace[f], inp = inputs[f - 1], keys = inp.keys ?? [];
    if (inp.late) c.lateSteps++;
    if (inp.mode !== undefined) c.modeChanges++;
    if (p.board !== 2 && s.board === 2) c.games++;
    c.maxLength = Math.max(c.maxLength, s.length);
    if (s.board === 2) c.minSpeed = Math.min(c.minSpeed, s.speed);
    if (!p.paused && s.paused) c.pauses++;
    // a game ends when the high score message or a dialog appears; it was won when the board filled up as it ate
    const ended = p.board === 2 && p.alert === null && p.dialog === null && (s.alert !== null || s.dialog !== null);
    if (s.length > p.length && (s.board === 2 || ended)) c.meals += (s.length - p.length) / 5;
    if (ended) {
      if (s.alert === null) c.endedNoMessage++;
      if (s.length > p.length && s.grid.every((row) => !/[.*]/.test(row))) c.wins++;
      else if (inWall(s)) c.deathsWall++; else c.deathsSelf++;
    }
    if (p.dialog !== "won" && s.dialog === "won") c.wonDialogs++;
    if (p.alert !== null && s.alert === null) {
      c.alerts++;
      const how = inp.click ? "click" : keys.map((k) => k.slice(1)).find((k) => ["Space", "Enter", "Escape"].includes(k)) ?? "?";
      c.closedBy[how] = (c.closedBy[how] ?? 0) + 1;
      if (s.board === 1) c.enterRestart++;
    }
    if (p.dialog === "welcome" && p.focus === "area" && keys.includes("-Space") && s.dialog === "welcome") c.stuckWelcome++;
    if (p.board === 0 && s.board === 1 && !s.grid.some((row) => row.includes("*"))) c.foodLost++;
    if (p.board === 2 && keys.filter((k) => k[0] === "+" && /^(Arrow|[wasd]$)/.test(k.slice(1))).length >= 2) c.multiKeySteps++;
    if (p.focus === "body" && p.board === 2 && keys.some((k) => /Arrow/.test(k))) c.noFocusKeys++;
  }
  if (c.minSpeed === Infinity) c.minSpeed = null;
  return c;
}

export async function runCase({ seed, viewport, player: play }) {
  const g = await openOriginal({ seed, viewport });
  try {
    const trace = [g.initial];
    const inputs = [];
    for (let i = 0; ; i++) {
      const inp = play(trace[trace.length - 1], i);
      if (!inp) break;
      const st = await g.step(inp);
      inputs.push(inp);
      trace.push(st);
    }
    return { tape: await g.tape(), inputs, trace };
  } finally { await g.close(); }
}

// the seed whose first food lands on the snake's start cell (row 2, column 2) on an R x C board, so the start-up
// covers it with the snake and the food is lost (see GAME.md)
export function lostFoodSeed(R, C, from = 1) {
  for (let s = from; ; s++) {
    const rnd = mulberry32(s);
    let row = 0, col = 0;
    for (;;) {
      row = Math.floor(rnd() * (R + 1)) + 1; col = Math.floor(rnd() * (C + 1)) + 1;
      if (row <= R && col <= C) break;
    }
    if (row === 2 && col === 2) return s;
  }
}

const VIEW = {
  tiny: { width: 200, height: 200 },      // 7 x 6 cells
  small: { width: 240, height: 240 },     // 9 x 8
  odd: { width: 517, height: 433 },       // 22 x 17 (both sizes leave a remainder)
  mid: { width: 640, height: 480 },       // 29 x 20
  wide: { width: 800, height: 600 },      // 37 x 26
  big: { width: 1280, height: 720 },      // 61 x 32
};

export function buildCases() {
  const R = (s) => mulberry32(s * 7919 + 17);
  const cases = [];
  const addCase = (name, seed, viewport, make) => cases.push({ name, seed, viewport: VIEW[viewport] ?? viewport, make: () => make(R(seed)) });
  const ALL = ["Easy", "Medium", "Hard", "Impossible", "Rush"];
  // the welcome dialog: nothing, then keys that do nothing there and the ones that start
  addCase("idle-welcome", 1, "mid", (r) => player({ r, frames: 300, games: 0 }));
  addCase("welcome-keys", 2, "mid", (r) => player({ r, frames: 1500, brains: ["wander"], extra: (obs, i, rr) => (obs.dialog === "welcome" && i < 60 && rr() < 0.4 ? { keys: [pick(rr, ["ArrowUp", "ArrowLeft", "x", "Escape", "w"])].flatMap((k) => ["+" + k, "-" + k]) } : null) }));
  // a mode chosen on the welcome dialog moves the focus to the board, and then Space and Enter no longer start
  addCase("mode-on-welcome", 3, "mid", (r) => player({ r, frames: 2500, modes: ALL, modeP: 1, start: ["Space", "Enter"], wait: [8, 20] }));
  // greedy players: whole games at every speed, on boards of several sizes
  addCase("greedy-medium-60fps", 11, "wide", (r) => player({ r, frames: 9000 }));
  addCase("greedy-easy-wasd", 12, "odd", (r) => player({ r, frames: 7000, keys: "wasd", modes: ["Easy"], modeP: 1 }));
  addCase("greedy-hard-mixed-dt", 13, "odd", (r) => player({ r, frames: 7000, dtMix: true, keys: "mixed", modes: ["Hard"], modeP: 1, mistake: 0.03 }));
  addCase("greedy-impossible-8ms", 14, "mid", (r) => player({ r, frames: 8000, dt: 8, modes: ["Impossible"], modeP: 1 }));
  addCase("greedy-every-mode", 15, "mid", (r) => player({ r, frames: 9000, dtMix: true, dts: [8, DT, 20, 33], modes: ALL, modeP: 0.7 }));
  addCase("greedy-big-board", 16, "big", (r) => player({ r, frames: 4000 }));
  addCase("slow-steps-100ms", 17, "mid", (r) => player({ r, frames: 3000, dt: 100, mistake: 0.05 }));
  // Rush: every meal takes 5 ms off the step until 30
  addCase("rush-to-the-floor", 21, "wide", (r) => player({ r, frames: 14000, dt: 8, modes: ["Rush"], modeP: 1, mistake: 0.002 }));
  addCase("rush-mixed-dt", 22, "odd", (r) => player({ r, frames: 8000, dtMix: true, dts: [8, 12, DT, 20], modes: ["Rush"], modeP: 1 }));
  // the high score message, closed with each key and by clicking; a new best every game
  addCase("ladder-alerts", 31, "small", (r) => player({ r, frames: 8000, brains: ["ladder"], mistake: 0, close: ["Space", "Enter", "Escape", "click"], wait: [1, 12] }));
  addCase("ladder-split-keys", 32, "odd", (r) => player({ r, frames: 8000, brains: ["ladder"], mistake: 0, split: 0.5, wait: [1, 8] }));
  // pausing, with mode changes and ignored keys while paused
  addCase("pauses", 41, "mid", (r) => player({ r, frames: 9000, pause: 0.01, modes: ALL, modeP: 0.3, stray: 0.05 }));
  // two or three arrows between moves (a turn queued behind a turn), and keys that are not arrows while moving
  addCase("quick-fingers", 42, "odd", (r) => player({ r, frames: 8000, spam: 0.2, stray: 0.01, keys: "mixed" }));
  addCase("wander", 43, "small", (r) => player({ r, frames: 5000, brains: ["wander"], dtMix: true }));
  // the page busy: late steps fire each timer that came due once, at the end
  addCase("stalls", 51, "mid", (r) => player({ r, frames: 6000, stall: 0.05 }));
  // winning: a cycle through every cell fills the board; then more games
  addCase("win-tiny", 61, "tiny", (r) => player({ r, frames: 6000, brains: ["cycle", "greedy"] }));
  addCase("win-rush", 62, "small", (r) => player({ r, frames: 9000, brains: ["cycle", "cycle", "greedy"], modes: ["Rush"], modeP: 1, dt: 10 }));
  // the first food drawn on the snake's own start cell: the start-up covers it, and that game has no food
  addCase("food-under-snake", lostFoodSeed(6, 7), "tiny", (r) => player({ r, frames: 2500, brains: ["wander", "greedy"] }));
  return cases;
}

export async function record({ only, log = () => {}, dir = here } = {}) {
  const cases = pickCases(buildCases(), only);
  let frames = 0, inputs = 0;
  const total = { closedBy: {} };
  await stageCases(path.join(dir, "cases"), async (write) => {
    for (const c of cases) {
      const { tape, inputs: inp, trace } = await runCase({ seed: c.seed, viewport: c.viewport, player: c.make() });
      write(`${c.name}.json`, JSON.stringify({ game: "snake", name: c.name, seed: c.seed, clock0: T0, viewport: c.viewport, tape, inputs: inp, trace }));
      const a = analyze(trace, inp);
      for (const k of Object.keys(a)) {
        if (a[k] !== null && typeof a[k] === "object") for (const [kk, v] of Object.entries(a[k])) total[k][kk] = (total[k][kk] ?? 0) + v;
        else if (k === "maxLength") total[k] = Math.max(total[k] ?? 0, a[k]);
        else if (k === "minSpeed") total[k] = a[k] === null ? total[k] ?? null : Math.min(total[k] ?? Infinity, a[k]);
        else total[k] = (total[k] ?? 0) + a[k];
      }
      frames += trace.length; inputs += inp.length;
      log(`${c.name.padEnd(22)} steps ${String(inp.length).padStart(5)} randoms ${String(tape.length).padStart(6)} games ${a.games} meals ${a.meals} wall ${a.deathsWall} self ${a.deathsSelf} wins ${a.wins} max ${a.maxLength} minSpeed ${a.minSpeed} alerts ${a.alerts} ${JSON.stringify(a.closedBy)} noMsg ${a.endedNoMessage} pauses ${a.pauses} lost ${a.foodLost}`);
    }
  }, { partial: !!only });
  return { cases: cases.length, inputs, frames, coverage: total };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv.slice(2);
  try {
    console.log(JSON.stringify(await record({ only: only.length ? only : undefined, log: console.log })));
  } catch (e) {
    if (e.code !== "ENOCASE") throw e;
    console.error(e.message);
    process.exitCode = 1;
  }
}
