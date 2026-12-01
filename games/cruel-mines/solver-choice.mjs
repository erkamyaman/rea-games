// Measures whether the solver's choice of layout can be reproduced from the rules (GAME.md, "Not covered").
//   node games/cruel-mines/solver-choice.mjs [--samples N]
// Part 1, on every recorded case, with the port: at each question, other layouts that fit the same board are
// drawn (N per question, default 6) and played with the same random numbers. If one of them would show a
// different board right after that reveal (other numbers, a loss, or another mine map at the end), the trace
// depends on WHICH layout the solver returned, not only on the rules.
// Part 2, on every recorded case, with the original's own solver: the original's game code (index.js, sat.js,
// lib/minisat.js, unmodified, read from originals/cruel-mines) runs in a Node vm with a stand-in for the page
// and replays the case's inputs and random numbers; each question's layout must equal the recorded one. Then
// the same formula is solved again as it is, with its clauses in reverse order, and with the boundary variables
// numbered the other way round, and two simple rules (each cell safe whenever the rest still fits, walking the
// cells in reading order or backwards) are tried. A layout that changes with the clause order is not a property of the board.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../../lib/rng.mjs";
import { createState, step, snapshot, mineMap, flood } from "./ports/web/cruel.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ORIGINAL = path.join(here, "../../originals/cruel-mines");
const arg = process.argv.indexOf("--samples");
const SAMPLES = arg > 0 ? Number(process.argv[arg + 1]) : 6;

function loadCases() {
  const dir = path.join(here, "cases");
  return fs.readdirSync(dir).filter((f) => /\.json(\.gz)?$/.test(f)).sort().map((f) => {
    const buf = fs.readFileSync(path.join(dir, f));
    return JSON.parse((f.endsWith(".gz") ? zlib.gunzipSync(buf) : buf).toString("utf8"));
  });
}

const rows = (g, f) => g.map((r, y) => r.map((v, x) => f(v, x, y)).join(""));
const show = (s, map) => ({
  labels: rows(s.labels, (v) => (v === null ? "." : String(v))),
  dead: false, map: map ? rows(map, (v) => (v ? "*" : ".")) : null,
});

// what the board shows right after one reveal with this layout and these random numbers
function outcome(s, ask, cells, x, y, tape) {
  let i = 0;
  const rng = () => (i < tape.length ? tape[i++] : 0.5);
  const map = mineMap(s, ask, cells, x, y, rng);
  const t = { w: s.w, h: s.h, mines: s.mines, state: "PLAYING", labels: s.labels.map((r) => r.slice()), flags: s.flags.map((r) => r.slice()), unsure: s.unsure.map((r) => r.slice()), revealed: s.revealed, undo: [[]] };
  if (map[y][x]) return { ...show(t, map), dead: true };
  flood(t, x, y, map);
  return show(t, t.state === "WIN" ? map : null);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function part1(cases) {
  const by = {};
  let example = null;
  for (const c of cases) {
    let used = 0, k = 0;
    const rng = () => c.tape[used++];
    const alt = mulberry32(17);
    const s = createState();
    const env = {
      rng,
      layout(ask, facts, x, y) {
        const rec = c.shapes[k++];
        const real = outcome(s, ask, rec.mines, x, y, c.tape.slice(used));
        const b = (by[ask] ??= { questions: 0, other: 0, differs: 0 });
        b.questions++;
        let other = false, differs = false;
        for (let n = 0; n < SAMPLES && !differs; n++) {
          const cells = facts.pick(ask, x, y, alt);
          if (same([...cells].sort(), [...rec.mines].sort())) continue;
          other = true;
          const o = outcome(s, ask, cells, x, y, c.tape.slice(used));
          if (!same(o, real)) {
            differs = true;
            const area = s.w * s.h;
            if (ask === "safe" && !o.dead && (!example || area < example.area))
              example = { case: c.name, area, ask, x, y, before: rows(s.labels, (v) => (v === null ? "." : String(v))), recorded: rec.mines, other: cells, recordedAfter: real.labels, otherAfter: o.labels };
          }
        }
        if (other) b.other++;
        if (differs) b.differs++;
        return { cells: rec.mines, note: null };
      },
    };
    for (const inp of c.inputs) step(s, inp, env);
  }
  return { by, example };
}

function loadOriginal(random) {
  const el = () => ({ value: "10", checked: false, addEventListener() {}, click() {}, classList: { add() {}, remove() {} }, style: {} });
  const ctx = { console: { log() {}, error() {}, warn() {} }, Math: Object.create(Math), document: { getElementById: el, createElement: el }, window: { addEventListener() {} }, navigator: {}, setTimeout() {}, clearTimeout() {} };
  ctx.Math.random = random;
  vm.createContext(ctx);
  for (const f of ["lib/minisat.js", "sat.js", "index.js"]) vm.runInContext(fs.readFileSync(path.join(ORIGINAL, f), "utf8"), ctx, { filename: f });
  return { Game: vm.runInContext("Game", ctx), Solver: vm.runInContext("Solver", ctx), solve: vm.runInContext("solveString", ctx) };
}

function part2(cases) {
  let tape = [], ti = 0;
  let o; // a fresh vm per case, so the solver's heap (it never frees its answers) does not grow over the corpus
  const r = { questions: 0, matchRecorded: 0, again: 0, reversed: 0, renumbered: 0, small: 0, safeFirstForward: 0, safeFirstBackward: 0 };
  const raw = (numVars, clauses) => {
    const text = [`p cnf ${numVars} ${clauses.length}`, ...clauses.map((cl) => cl.join(" ") + " 0")].join("\n");
    const out = o.solve(text, text.length);
    if (!out.startsWith("SAT")) return null;
    const m = [];
    for (const t of out.slice(4).split(" ")) { const n = parseInt(t, 10); if (n > 0) m[n] = true; else m[-n] = false; }
    return m;
  };
  const NAMES = { anySafeShape: "safe", anyDangerousShape: "mine", anyShapeWithOneEmpty: "outsideEmpty", anyShapeWithRemaining: "outsideMine" };
  let expect = [];
  const wrap = () => { for (const [name] of Object.entries(NAMES)) {
    const orig = o.Solver.prototype[name];
    o.Solver.prototype[name] = function (...args) {
      // the formula of this question: the solver's clauses plus the one the question adds
      const saved = this.sat.clauses;
      this.sat.clauses = saved.slice();
      if (name === "anySafeShape") this.sat.assert([-(args[0] + 1)]);
      else if (name === "anyDangerousShape") this.sat.assert([args[0] + 1]);
      else if (name === "anyShapeWithOneEmpty") this.sat.assertCounterAtLeast(this.minMines - this.numCachedTrue + 1);
      else this.sat.assertCounterAtMost(this.maxMines - this.numCachedTrue - 1);
      const clauses = this.sat.clauses;
      this.sat.clauses = saved;
      const shape = orig.apply(this, args);
      const n = this.numMines, nv = this.sat.numVars;
      const cells = (m) => (m ? [...Array(n).keys()].filter((i) => m[i + 1]).map((i) => this.map.boundary[i].slice()).sort((p, q) => p[1] - q[1] || p[0] - q[0]) : null);
      const got = cells(shape.mines.reduce((m, v, i) => { m[i + 1] = v; return m; }, []));
      const want = expect.shift();
      r.questions++;
      if (want && same(got, want.mines)) r.matchRecorded++;
      if (n > 0) {
        if (same(cells(raw(nv, clauses)), got)) r.again++;
        if (same(cells(raw(nv, clauses.slice().reverse())), got)) r.reversed++;
        const flip = (v) => (v <= n ? n + 1 - v : v);
        const m2 = raw(nv, clauses.map((cl) => cl.map((l) => Math.sign(l) * flip(Math.abs(l)))));
        const back = []; for (let i = 1; i <= n; i++) back[i] = m2[flip(i)];
        if (same(cells(back), got)) r.renumbered++;
        if (n <= 30) {
          r.small++;
          // walk the cells in reading order (or backwards), keep each one safe whenever the rest still fits
          for (const [key, order] of [["safeFirstForward", false], ["safeFirstBackward", true]]) {
            const ids = [...Array(n).keys()].sort((a, b) => {
              const [ax, ay] = this.map.boundary[a], [bx, by] = this.map.boundary[b];
              return (ay - by || ax - bx) * (order ? -1 : 1);
            });
            const fixed = [];
            for (const i of ids) fixed.push(raw(nv, [...clauses, ...fixed, [-(i + 1)]]) ? [-(i + 1)] : [i + 1]);
            const m = []; for (const [l] of fixed) m[Math.abs(l)] = l > 0;
            if (same(cells(m), got)) r[key]++;
          }
        }
      } else { r.again++; r.reversed++; r.renumbered++; }
      return shape;
    };
  } };
  for (const c of cases) {
    tape = c.tape; ti = 0; expect = c.shapes.slice();
    o = loadOriginal(() => tape[ti++]);
    wrap();
    let g = new o.Game(10, 10, 20);
    g.refresh = () => {};
    for (const { action: a } of c.inputs) {
      if (!a) continue;
      if (a.type === "new") { g = new o.Game(a.w, a.h, a.mines); g.refresh = () => {}; }
      else if (a.type === "reveal") g.reveal(a.x, a.y);
      else if (a.type === "flag") g.toggleFlag(a.x, a.y);
      else if (a.type === "chord") g.revealAround(a.x, a.y);
      else if (a.type === "undo" && g.state === "DEAD") g.undo();
    }
    if (ti !== c.tape.length || expect.length) throw new Error(`${c.name}: the vm replay used ${ti} of ${c.tape.length} random numbers and left ${expect.length} layouts`);
  }
  return r;
}

const cases = loadCases();
const p1 = part1(cases);
console.log(`Part 1 (port, ${SAMPLES} other layouts drawn per question):`);
for (const [ask, b] of Object.entries(p1.by)) console.log(`  ${ask.padEnd(12)} ${String(b.questions).padStart(5)} questions, another layout fits in ${b.other}, another layout changes the board in ${b.differs}`);
if (p1.example) console.log("  example:", JSON.stringify(p1.example));
const p2 = part2(cases);
console.log("Part 2 (the original's solver in a vm):");
console.log(`  ${p2.questions} questions, recorded layout reproduced ${p2.matchRecorded}`);
console.log(`  same formula again: same layout ${p2.again}; clauses reversed: ${p2.reversed}; boundary variables renumbered: ${p2.renumbered}`);
console.log(`  boundary of 30 cells or fewer: ${p2.small}; rule "safe first, reading order" gives the same layout: ${p2.safeFirstForward}; backwards: ${p2.safeFirstBackward}`);
