// Records the ORIGINAL cruel mine game (originals/cruel-mines, MIT) into replayable cases.
// The page runs unmodified in headless Chrome (driver.mjs). A case is { game, name, seed, clock0, tape, shapes,
// inputs, trace }:
//   tape    every random number the original drew, in order
//   shapes  every mine layout its solver returned, in order: { ask, mines: [[x, y], ...] } (boundary cells only)
//   inputs  { dt, action } per step; action is reveal / flag / chord {x, y}, undo, hint, or new {w, h, mines}
//   trace   the state after each step, the state right after load first
// Inputs come from scripted bots that look only at the previous step's state (labels, flags, the solver's
// per-cell facts in `hints`, and the game state), so they react to the game. Every number in a trace comes from
// the original.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../../lib/rng.mjs";
import { stageCases } from "../../lib/stage.mjs";
import { openOriginal, T0 } from "./driver.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const pick = (r, a) => a[Math.floor(r() * a.length)];
const DTS = [0, 40, 250, 600, 1000, 1500];

function cells(o, pred) {
  const out = [];
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) if (pred(x, y)) out.push([x, y]);
  return out;
}
const around = (o, x, y) => cells(o, (x0, y0) => Math.abs(x0 - x) <= 1 && Math.abs(y0 - y) <= 1 && (x0 !== x || y0 !== y));
const hidden = (o, x, y) => o.labels[y][x] === ".";
const flagged = (o, x, y) => o.flags[y][x] === "F";

// a bot: (obs, i) -> { dt, action } | null. Knobs (all chances per step):
//   guess    reveal an undecided boundary cell while a safe one exists (the game makes it a mine)
//   outside  reveal a cell off the boundary while a boundary cell may be safe (a mine too)
//   flag     flag a cell the solver says must be a mine; chord: reveal around a number whose flags are all placed
//   wrongFlag flag a cell that may be safe; blindChord: chord around a number even when a flag there may be wrong
//   (a wrong mark is taken back now and then); offFlags: flag the last few cells off the boundary; hint: press the hint button; cycle: right-click a flag on to "?" and off
//   noise    an action that should do nothing (reveal a number, flag a number, chord with too few flags)
//   lost     what to do after a loss: "undo" (default) or a new board; after: steps to keep acting after the end
function bot({ r, boards, guess = 0, outside = 0, flag = 0.3, chord = 0.3, wrongFlag = 0, offFlags = false, blindChord = 0, hint = 0, cycle = 0, noise = 0, dt = null, maxSteps = 900, after = 4 }) {
  let board = -1, ended = 0, steps = 0;
  const at = (type, [x, y]) => ({ type, x, y });
  const next = () => { board++; ended = 0; return board < boards.length ? { type: "new", ...boards[board] } : null; };
  return (o) => {
    if (steps++ >= maxSteps) return null;
    const t = dt ?? pick(r, DTS);
    const act = (action) => (action ? { dt: t, action } : null);
    if (board < 0) return act(next());
    const w = o.w !== boards[board].w || o.h !== boards[board].h;
    if (w) throw new Error("board size did not change as asked");
    if (o.state !== "PLAYING") {
      // after the end: a few actions the game ignores (and undo after a loss), then the next board
      if (ended++ < after) {
        if (o.state === "DEAD" && ended === after) return act({ type: "undo" });
        const any = pick(r, cells(o, () => true));
        return act(at(pick(r, ["reveal", "flag", "chord"]), any)) ?? act({ type: "hint" });
      }
      if (o.state === "DEAD") return act({ type: "undo" });
      return act(next());
    }
    const H = (x, y) => o.hints[y][x];
    const unknown = cells(o, (x, y) => hidden(o, x, y) && !flagged(o, x, y));
    const safe = unknown.filter(([x, y]) => H(x, y) === "S");
    const maybe = unknown.filter(([x, y]) => H(x, y) === "U");
    const deadly = unknown.filter(([x, y]) => H(x, y) === "M");
    const off = unknown.filter(([x, y]) => H(x, y) === ".");
    const numbers = cells(o, (x, y) => !hidden(o, x, y) && o.labels[y][x] !== "0");
    const ready = numbers.filter(([x, y]) => {
      const n = around(o, x, y);
      return n.some(([a, b]) => hidden(o, a, b) && !flagged(o, a, b)) && n.filter(([a, b]) => flagged(o, a, b)).length === Number(o.labels[y][x]);
    });
    // a chord is "sure" when every flag around the number sits on a cell the solver says must be a mine
    const sure = ready.filter(([x, y]) => around(o, x, y).every(([a, b]) => !flagged(o, a, b) || H(a, b) === "M"));
    const wrongMarks = cells(o, (x, y) => hidden(o, x, y) && o.flags[y][x] !== "." && H(x, y) !== "M");
    const u = r();
    if (hint && u < hint) return act({ type: "hint" });
    if (noise && r() < noise && numbers.length) return act(at(pick(r, ["reveal", "flag", "chord"]), pick(r, numbers)));
    if (cycle && r() < cycle) {
      const f = cells(o, (x, y) => hidden(o, x, y) && o.flags[y][x] !== ".");
      if (f.length) return act(at("flag", pick(r, f)));
    }
    if (offFlags && off.length && off.length <= 8 && r() < 0.5) return act(at("flag", pick(r, off)));
    if (wrongFlag && r() < wrongFlag && (maybe.length || off.length)) return act(at("flag", pick(r, maybe.length ? maybe : off)));
    if (flag && r() < flag && deadly.length) return act(at("flag", pick(r, deadly)));
    if (wrongMarks.length && r() < 0.3) return act(at("flag", pick(r, wrongMarks))); // take a wrong mark back (F, then ?)
    if (chord && r() < chord && sure.length) return act(at("chord", pick(r, sure)));
    if (blindChord && r() < blindChord && ready.length) return act(at("chord", pick(r, ready)));
    if (guess && r() < guess && safe.length && maybe.length) return act(at("reveal", pick(r, maybe)));
    if (outside && r() < outside && off.length && (safe.length || maybe.length)) return act(at("reveal", pick(r, off)));
    if (safe.length) return act(at("reveal", pick(r, safe)));
    if (maybe.length) return act(at("reveal", pick(r, maybe))); // no safe cell: a forced guess
    if (off.length) return act(at("reveal", pick(r, off)));
    if (sure.length) return act(at("chord", pick(r, sure)));
    // only flagged cells are left hidden (a wrong flag hides the last safe cell): take one flag off
    const f = cells(o, (x, y) => hidden(o, x, y) && o.flags[y][x] !== ".");
    if (f.length) return act(at("flag", pick(r, f)));
    return null;
  };
}

// a fixed list of inputs (for the edges); `then` takes over when it runs out
function script(list, then = null) {
  let i = 0;
  return (o, n) => (i < list.length ? list[i++] : then ? then(o, n) : null);
}
const A = (type, x, y, dt = 0) => ({ dt, action: { type, x, y } });

export function buildCases() {
  const R = (s) => mulberry32(s * 7919 + 101);
  const cases = [];
  const add = (name, seed, make) => cases.push({ name, seed, make: () => make(R(seed)) });
  const B = (w, h, mines) => ({ w, h, mines });
  // careful play: only cells the solver proves safe, forced guesses when there are none; boards from every preset
  add("win-8x8", 1, (r) => bot({ r, boards: [B(8, 8, 8)] }));
  add("win-10x10", 2, (r) => bot({ r, boards: [B(10, 10, 20), B(10, 10, 20)] }));
  add("win-15x15", 3, (r) => bot({ r, boards: [B(15, 15, 50)] }));
  add("win-dense-10x10", 4, (r) => bot({ r, boards: [B(10, 10, 50), B(10, 10, 50)] }));
  add("win-30x16", 5, (r) => bot({ r, boards: [B(30, 16, 99)], flag: 0.5, chord: 0.5 }));
  // guessing while a safe cell exists, and guessing off the boundary: the game picks a mine, then undo
  add("greedy-guesses", 6, (r) => bot({ r, boards: [B(8, 8, 8), B(10, 10, 20), B(15, 15, 50)], guess: 0.25 }));
  add("outside-guesses", 7, (r) => bot({ r, boards: [B(8, 8, 8), B(10, 10, 20), B(10, 10, 50)], outside: 0.2 }));
  // chords with right and wrong flags, flag cycles, ignored actions
  add("chords-and-flags", 8, (r) => bot({ r, boards: [B(10, 10, 20), B(15, 15, 50)], flag: 0.7, chord: 0.8, wrongFlag: 0.08, blindChord: 0.3, cycle: 0.05 }));
  add("noise", 9, (r) => bot({ r, boards: [B(8, 8, 8), B(10, 10, 20)], noise: 0.2, cycle: 0.1, wrongFlag: 0.05, guess: 0.05 }));
  // the hint button in every situation, presses closer together than its 1 s timer, and the clock at 0 ms steps
  add("hints", 10, (r) => bot({ r, boards: [B(8, 8, 8), B(10, 10, 50), B(10, 10, 20)], hint: 0.3, wrongFlag: 0.1, outside: 0.05 }));
  // flags off the boundary on crowded boards, then the hint: the original's answer about them (see GAME.md, Quirks)
  add("hint-outside-flags", 14, (r) => bot({ r, boards: [B(10, 10, 50), B(8, 8, 30), B(10, 10, 50), B(6, 6, 20)], hint: 0.35, offFlags: true, dt: 300 }));
  add("hints-every-step", 11, (r) => bot({ r, boards: [B(10, 10, 20)], hint: 0.5, dt: 400 }));
  // a mix over many boards, losing and starting again
  add("marathon", 12, (r) => bot({ r, boards: [B(15, 15, 50), B(10, 10, 50), B(8, 8, 8), B(15, 15, 50), B(10, 10, 20)], guess: 0.08, outside: 0.05, wrongFlag: 0.03, blindChord: 0.1, hint: 0.05, noise: 0.03, maxSteps: 1500 }));
  // edges: tiny and one-row boards, the most mines a board allows, a first click that wins, flood fill over
  // flags and "?" marks, new boards in the middle of a game, undo when it is not allowed
  add("edges", 13, (r) => script([
    A("undo"), A("hint", 0, 0, 500), A("flag", 0, 0), A("flag", 0, 0), A("chord", 0, 0), A("flag", 1, 0), A("flag", 2, 0), A("flag", 2, 0),
    A("reveal", 1, 0), A("hint", 0, 0, 2000), A("reveal", 5, 5),
    { dt: 0, action: { type: "new", w: 3, h: 3, mines: 8 } }, A("reveal", 1, 1), A("undo"), A("reveal", 0, 0),
    { dt: 0, action: { type: "new", w: 2, h: 1, mines: 1 } }, A("reveal", 1, 0),
    { dt: 0, action: { type: "new", w: 7, h: 1, mines: 2 } }, A("reveal", 0, 0), A("reveal", 6, 0),
    { dt: 0, action: { type: "new", w: 1, h: 6, mines: 3 } }, A("reveal", 0, 5), A("hint"),
    { dt: 0, action: { type: "new", w: 4, h: 4, mines: 1 } }, A("flag", 3, 3), A("flag", 2, 2), A("flag", 2, 2), A("reveal", 0, 0),
    { dt: 0, action: { type: "new", w: 30, h: 30, mines: 1 } }, A("reveal", 15, 15),
    { dt: 0, action: { type: "new", w: 5, h: 5, mines: 24 } }, A("reveal", 2, 2), A("reveal", 0, 0),
    { dt: 0, action: { type: "new", w: 6, h: 6, mines: 30 } },
  ], bot({ r, boards: [B(6, 6, 30), B(5, 5, 12), B(9, 9, 10)], guess: 0.1, outside: 0.1 })));
  return cases;
}

export async function runCase({ seed, player, clockDrift = 0 }) {
  const g = await openOriginal({ seed, clockDrift });
  try {
    const trace = [g.initial];
    const inputs = [];
    for (let i = 0; ; i++) {
      const inp = player(trace[trace.length - 1], i);
      if (!inp) break;
      inputs.push(inp);
      trace.push(await g.step(inp));
    }
    const shapes = await g.shapes();
    if (shapes.some((s) => !s.found)) throw new Error("the solver found no layout for a question the game asked");
    const asked = trace.reduce((n, s) => n + s.asked.length, 0);
    if (asked !== shapes.length) throw new Error(`traced ${asked} questions, recorded ${shapes.length} layouts`);
    return { tape: await g.tape(), shapes: shapes.map(({ ask, mines }) => ({ ask, mines })), inputs, trace };
  } finally { await g.close(); }
}

export function analyze(trace, inputs) {
  const c = { wins: 0, losses: 0, undos: 0, chords: 0, hints: 0, boards: 0, smallestBoard: null, largestBoard: null, forcedGuesses: 0, outsideSafe: 0, asks: {} };
  for (let i = 1; i < trace.length; i++) {
    const p = trace[i - 1], s = trace[i], a = inputs[i - 1].action;
    if (p.state === "PLAYING" && s.state === "WIN") c.wins++;
    if (p.state === "PLAYING" && s.state === "DEAD") c.losses++;
    if (p.state === "DEAD" && s.state === "PLAYING") c.undos++;
    if (a?.type === "chord" && s.asked.length) c.chords++;
    if (s.hint !== null && a?.type === "hint" && p.state === "PLAYING") c.hints++;
    if (a?.type === "new") {
      c.boards++;
      const board = { w: a.w, h: a.h };
      const area = board.w * board.h;
      if (!c.smallestBoard || area < c.smallestBoard.w * c.smallestBoard.h) c.smallestBoard = board;
      if (!c.largestBoard || area > c.largestBoard.w * c.largestBoard.h) c.largestBoard = board;
    }
    for (const q of s.asked) c.asks[q] = (c.asks[q] ?? 0) + 1;
    if (a?.type === "reveal" && s.asked[0] === "safe" && p.hints[a.y][a.x] === "U") c.forcedGuesses++;
    if (a?.type === "reveal" && s.asked[0] === "outsideEmpty" && p.hints.some((row) => row !== ".".repeat(p.w))) c.outsideSafe++;
  }
  return c;
}

export async function record({ only, log = () => {}, dir = here } = {}) {
  const cases = buildCases().filter((c) => !only || only.includes(c.name));
  let frames = 0, inputs = 0;
  await stageCases(path.join(dir, "cases"), async (write) => {
    for (const c of cases) {
      const { tape, shapes, inputs: inp, trace } = await runCase({ seed: c.seed, player: c.make() });
      write(`${c.name}.json`, JSON.stringify({ game: "cruel-mines", name: c.name, seed: c.seed, clock0: T0, tape, shapes, inputs: inp, trace }));
      frames += trace.length; inputs += inp.length;
      const a = analyze(trace, inp);
      log(`${c.name.padEnd(18)} steps ${String(inp.length).padStart(4)} randoms ${String(tape.length).padStart(5)} layouts ${String(shapes.length).padStart(4)} boards ${a.boards} sizes ${a.smallestBoard ? `${a.smallestBoard.w}x${a.smallestBoard.h}-${a.largestBoard.w}x${a.largestBoard.h}` : "-"} won ${a.wins} lost ${a.losses} undos ${a.undos} chords ${a.chords} hints ${a.hints} forced guesses ${a.forcedGuesses} outside safe ${a.outsideSafe} asks ${JSON.stringify(a.asks)}`);
    }
    // the clock only times the solver: the same case with a clock that jumps 7 ms on every read records the same
    if (!only || only.includes("win-10x10")) {
      const c = buildCases().find((k) => k.name === "win-10x10");
      const a = await runCase({ seed: c.seed, player: c.make() });
      const b = await runCase({ seed: c.seed, player: c.make(), clockDrift: 7 });
      const same = JSON.stringify(a) === JSON.stringify(b);
      log(`clock check (win-10x10 with a clock that moves 7 ms per read): ${same ? "identical" : "DIFFERENT"}`);
      if (!same) throw new Error("the clock changed the recording");
    }
  }, { partial: !!only });
  return { cases: cases.length, inputs, frames };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await record({ log: console.log })));
