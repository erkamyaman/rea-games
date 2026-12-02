// Records the ORIGINAL 2048 (originals/2048/src, MIT) into replayable cases.
// The original is run unmodified inside a vm. Only its inputs are replaced:
// Math.random (a tape records every value it hands out), the input manager,
// the actuator and the storage, which are the browser parts of the game.
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../../lib/rng.mjs";
import { stageCases } from "../../lib/stage.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "../../originals/2048/src");
const load = (f) => fs.readFileSync(path.join(src, f), "utf8");

export function runOriginal({ seed, initial, inputs }) {
  const rand = mulberry32(seed);
  const tape = [];
  const handlers = {};
  let last = null;
  let best = 0;
  let saved = initial ?? null;

  const ctx = vm.createContext({});
  vm.runInContext("Math.random = __rand;", Object.assign(ctx, { __rand: () => { const v = rand(); tape.push(v); return v; } }));
  ctx.InputManager = function () { this.on = (e, cb) => { handlers[e] = cb; }; };
  ctx.Actuator = function () {
    this.actuate = (grid, meta) => {
      last = {
        grid: grid.cells.map((col) => col.map((t) => (t ? t.value : 0))),
        score: meta.score, over: meta.over, won: meta.won, terminated: meta.terminated, best: meta.bestScore,
      };
    };
    this.continueGame = () => {};
  };
  ctx.StorageManager = function () {
    this.getBestScore = () => best;
    this.setBestScore = (s) => { best = s; };
    this.getGameState = () => saved;
    this.setGameState = (s) => { saved = s; };
    this.clearGameState = () => { saved = null; };
  };
  for (const f of ["tile.js", "grid.js", "game_manager.js"]) vm.runInContext(load(f), ctx);
  const gm = vm.runInContext("new GameManager(4, InputManager, Actuator, StorageManager);", ctx);
  // keepPlaying() does not actuate, so "terminated" is read from the manager, as the page does
  const snap = () => ({ ...JSON.parse(JSON.stringify(last)), terminated: gm.isGameTerminated() });

  const trace = [snap()];
  for (const i of inputs) {
    if (i.t === "move") handlers.move(i.d);
    else if (i.t === "restart") handlers.restart();
    else if (i.t === "keep") handlers.keepPlaying();
    trace.push(snap());
  }
  return { tape, trace };
}

function makeInputs(kind, seed, n) {
  const r = mulberry32(seed * 7919 + 13);
  const out = [];
  for (let k = 0; k < n; k++) {
    if (kind === "random") out.push({ t: "move", d: Math.floor(r() * 4) });
    else if (kind === "corner") {
      // left/down most of the time, sometimes right or up, as a human would
      const x = r();
      out.push({ t: "move", d: x < 0.45 ? 3 : x < 0.9 ? 2 : x < 0.97 ? 1 : 0 });
    } else if (kind === "restarts") {
      out.push(r() < 0.02 ? { t: "restart" } : { t: "move", d: Math.floor(r() * 4) });
    }
  }
  return out;
}

const winGrid = (rows) => ({
  grid: { size: 4, cells: rows.map((col, x) => col.map((v, y) => (v ? { position: { x, y }, value: v } : null))) },
  score: 20000, over: false, won: false, keepPlaying: false,
});

export function buildCases() {
  const cases = [];
  for (let s = 1; s <= 6; s++) cases.push({ name: `random-${s}`, seed: s, kind: "random", n: 600 });
  for (let s = 1; s <= 6; s++) cases.push({ name: `corner-${s}`, seed: 100 + s, kind: "corner", n: 3000 });
  for (let s = 1; s <= 2; s++) cases.push({ name: `restarts-${s}`, seed: 200 + s, kind: "restarts", n: 800 });
  // a saved game one merge from the win, to cover won / terminated / keepPlaying
  const near = winGrid([[1024, 1024, 0, 0], [2, 4, 8, 16], [32, 64, 128, 256], [0, 0, 0, 0]]);
  cases.push({
    name: "win-then-keep-playing", seed: 301, initial: near,
    inputs: [{ t: "move", d: 0 }, { t: "move", d: 1 }, { t: "move", d: 3 }, { t: "keep" }, { t: "move", d: 1 }, { t: "move", d: 2 }, { t: "move", d: 3 }, { t: "restart" }, { t: "move", d: 0 }],
  });
  // a saved game with no moves left: the game must end on the move that fills the board
  const full = winGrid([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 0]]);
  // which seed ends it depends on the value the new tile gets, so take the first seed that does
  const fillInputs = [{ t: "move", d: 2 }, { t: "move", d: 0 }, { t: "move", d: 1 }, { t: "restart" }, { t: "move", d: 3 }];
  let fillSeed = 302;
  while (!runOriginal({ seed: fillSeed, initial: full, inputs: fillInputs }).trace.some((t) => t.over)) fillSeed++;
  cases.push({ name: "board-fills-then-over", seed: fillSeed, initial: full, inputs: fillInputs });
  // late-game boards: big tiles everywhere, random play, so merges of every size are covered
  const late = [
    [[512, 256, 128, 64], [32, 16, 8, 4], [0, 0, 0, 0], [0, 0, 0, 0]],
    [[1024, 512, 0, 0], [256, 256, 0, 0], [128, 128, 64, 64], [2, 2, 4, 4]],
    [[2, 0, 0, 2], [0, 1024, 1024, 0], [0, 0, 0, 0], [4, 0, 0, 4]],
  ];
  late.forEach((rows, i) => cases.push({ name: `late-game-${i + 1}`, seed: 400 + i, kind: "random", n: i === 2 ? 30 : 400, initial: winGrid(rows) }));
  return cases;
}

// ---- coverage read off a recorded case (trace, inputs and tape only, independent of any port)
const same = (a, b) => a.score === b.score && a.over === b.over && a.won === b.won && a.terminated === b.terminated
  && a.grid.every((col, x) => col.every((v, y) => v === b.grid[x][y]));
const free = (s) => s.grid.flat().filter((v) => v === 0).length;
export function analyze(trace, inputs, tape, { initial = null } = {}) {
  const c = {
    moves: 0, restarts: 0, keeps: 0, movesUnchanged: 0, movesAfterEnd: 0, games: initial ? 0 : 1, restored: initial ? 1 : 0, gamesOver: 0, wins: 0, winsKept: 0,
    maxTile: 0, maxScore: 0, spawns: 0, fours: 0, spawnsIntoLastCell: 0, foursIntoLastCell: 0, maxFreeAtMoveSpawn: 0,
  };
  // every Math.random call is addRandomTile's: a value draw (4 when 0.9 or more), then a place draw
  if (tape.length % 2) throw new Error(`the tape has ${tape.length} numbers, not value/place pairs`);
  let pair = 0;
  const spawn = (freeBefore) => {
    const four = tape[2 * pair] >= 0.9;
    pair++; c.spawns++;
    if (four) c.fours++;
    if (freeBefore === 1) { c.spawnsIntoLastCell++; if (four) c.foursIntoLastCell++; }
  };
  const start = () => { spawn(16); spawn(15); };
  if (!initial) start(); // a saved game is restored without new tiles
  const look = (s) => { c.maxTile = Math.max(c.maxTile, ...s.grid.flat()); c.maxScore = Math.max(c.maxScore, s.score); };
  look(trace[0]);
  for (let f = 1; f < trace.length; f++) {
    const p = trace[f - 1], s = trace[f], i = inputs[f - 1];
    if (i.t === "move") {
      c.moves++;
      if (p.terminated) c.movesAfterEnd++;
      if (same(p, s)) c.movesUnchanged++;
      // a move that changed the board added a tile into one of the cells left free after the move
      else { const before = free(s) + 1; spawn(before); c.maxFreeAtMoveSpawn = Math.max(c.maxFreeAtMoveSpawn, before); }
    } else if (i.t === "restart") { c.restarts++; c.games++; start(); }
    else if (i.t === "keep") { c.keeps++; if (p.won && p.terminated && !s.terminated) c.winsKept++; }
    if (s.over && !p.over) c.gamesOver++;
    if (s.won && !p.won) c.wins++;
    look(s);
  }
  if (2 * pair !== tape.length) throw new Error(`${pair} tiles were added, but the tape holds ${tape.length / 2} value/place pairs`);
  return c;
}

export async function record({ dir = here, log = console.log } = {}) {
  const cases = buildCases();
  const total = {};
  const inputs = await stageCases(path.join(dir, "cases"), (write) => {
    let n = 0;
    for (const c of cases) {
      const inputs = c.inputs ?? makeInputs(c.kind, c.seed, c.n);
      const { tape, trace } = runOriginal({ seed: c.seed, initial: c.initial, inputs });
      write(`${c.name}.json`, JSON.stringify({ game: "2048", name: c.name, initial: c.initial ?? null, tape, inputs, trace }));
      const a = analyze(trace, inputs, tape, { initial: c.initial });
      for (const [k, v] of Object.entries(a)) total[k] = k.startsWith("max") ? Math.max(total[k] ?? 0, v) : (total[k] ?? 0) + v;
      log(`${c.name.padEnd(22)} moves ${String(a.moves).padStart(5)} unchanged ${String(a.movesUnchanged).padStart(4)} games ${a.games} over ${a.gamesOver} won ${a.wins} max tile ${a.maxTile}`);
      n += inputs.length;
    }
    return n;
  });
  return { cases: cases.length, inputs, coverage: total };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await record());
