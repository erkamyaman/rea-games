// Cruel mines rules, written from games/cruel-mines/GAME.md. Pure logic: no DOM, no clock of its own.
// `env.rng()` gives the random numbers (the tape, or Math.random in the play page) and
// `env.layout(ask, facts, x, y)` gives the boundary mines for a question (the recorded ones when replaying a case,
// the port's own pick in the play page). It returns { cells, note }: `note` is added to the traced question when
// the layout could not be used as recorded.
import { analyze, neighbors } from "./solver.mjs";

export const START = { w: 10, h: 10, mines: 20 };
export const PRESETS = [
  { w: 8, h: 8, mines: 8 },
  { w: 10, h: 10, mines: 20 },
  { w: 15, h: 15, mines: 50 },
  { w: 10, h: 10, mines: 50 },
];
export const HINT_MS = 1000;
export const MESSAGES = {
  wrongFlag: "You flagged a cell that could be empty.",
  anywhere: "You can play anywhere!",
  safe: "There are safe cells.",
  guess: "There are no safe cells, but you can guess.",
  deadly: "All surrounding cells are deadly. You need to play elsewhere.",
};

const grid = (w, h, v) => Array.from({ length: h }, () => Array(w).fill(v));

function newBoard(s, { w, h, mines }) {
  Object.assign(s, {
    w, h, mines,
    state: "PLAYING",
    labels: grid(w, h, null),
    flags: grid(w, h, false),
    unsure: grid(w, h, false),
    revealed: 0,
    known: grid(w, h, null),
    undo: [],
    mineMap: null,
    death: null,
  });
  recalc(s);
}

export function createState() {
  const s = { t: 0, hint: null, hideAt: [], asked: [] };
  newBoard(s, START);
  return s;
}

// The facts, plus the original's memory of decided cells (GAME.md, "Quirks": the outside-flag hint). `known` holds
// true (mine) or false (safe) for cells decided earlier; it is cleared by undo and by a new board.
function recalc(s) {
  const { w, h, labels, known } = s;
  // a number with exactly as many hidden neighbours as its value: all of them are mines
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (labels[y][x] === null) continue;
    const hid = neighbors(x, y, w, h).filter(([x0, y0]) => labels[y0][x0] === null);
    if (hid.length && hid.length === labels[y][x]) for (const [x0, y0] of hid) known[y0][x0] = true;
  }
  const f = analyze(w, h, labels, s.mines);
  let mines = 0, open = 0;
  for (const [x, y] of f.boundary) if (known[y][x] === null) open++; else if (known[y][x]) mines++;
  // the outside-flag question cannot ask for more boundary mines than there are undecided cells left to hold them
  if (f.lo - mines >= open) f.outsideCanBeSafe = true;
  f.boundary.forEach(([x, y], i) => { if (known[y][x] === null && f.canSafe[i] !== f.canMine[i]) known[y][x] = f.canMine[i]; });
  s.facts = f;
}

function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const x = a[i]; a[i] = a[j]; a[j] = x;
  }
}

// mines placed outside the boundary: shuffle the outside cells (row by row), take the first `count`
function addOutside(s, map, count, ex, rng) {
  if (count <= 0) return;
  const list = [];
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++)
    if (s.labels[y][x] === null && s.facts.index[y][x] === null && !(ex && ex[0] === x && ex[1] === y)) list.push([x, y]);
  shuffle(list, rng);
  // count never exceeds the list for a layout that fits; the bound only matters after a difference (run.mjs)
  for (let i = 0; i < count && i < list.length; i++) { const [x, y] = list[i]; map[y][x] = true; }
}

// the whole mine map for one reveal: the layout's boundary mines, then the rest placed outside from the tape
export function mineMap(s, ask, cells, x, y, rng) {
  const map = grid(s.w, s.h, false);
  for (const [cx, cy] of cells) if (map[cy] && cx >= 0 && cx < s.w) map[cy][cx] = true;
  const left = s.mines - cells.length;
  if (ask === "outsideMine") { map[y][x] = true; addOutside(s, map, left - 1, [x, y], rng); }
  else addOutside(s, map, left, ask === "outsideEmpty" ? [x, y] : null, rng);
  return map;
}

export function flood(s, x, y, map) {
  let n = 0;
  for (const [x0, y0] of neighbors(x, y, s.w, s.h)) if (map[y0][x0]) n++;
  s.undo[s.undo.length - 1].push({ x, y, flag: s.flags[y][x], unsure: s.unsure[y][x] });
  s.flags[y][x] = false;
  s.unsure[y][x] = false;
  s.labels[y][x] = n;
  s.revealed++;
  if (s.revealed + s.mines === s.w * s.h) { s.state = "WIN"; s.mineMap = map; return; }
  if (n === 0) for (const [x0, y0] of neighbors(x, y, s.w, s.h)) if (s.labels[y0][x0] === null) flood(s, x0, y0, map);
}

function reveal(s, x, y, around, env) {
  if (!(s.state === "PLAYING" && s.labels[y][x] === null && !s.flags[y][x])) return;
  if (!around) s.undo.push([]);
  const f = s.facts;
  const idx = f.index[y][x];
  let ask;
  if (idx === null) ask = f.boundary.length === 0 || f.outsideIsSafe || !f.hasNonDeadly ? "outsideEmpty" : "outsideMine";
  else ask = f.canSafe[idx] && (!f.canMine[idx] || !f.hasSafe) ? "safe" : "mine";
  const { cells, note } = env.layout(ask, f, x, y);
  s.asked.push(note ? `${ask}: ${note}` : ask);

  const map = mineMap(s, ask, cells, x, y, env.rng);
  if (map[y][x]) { s.state = "DEAD"; s.death = [x, y]; s.mineMap = map; }
  else flood(s, x, y, map);
  recalc(s);
}

function chord(s, x, y, env) {
  if (!(s.state === "PLAYING" && s.labels[y][x] !== null)) return;
  const ns = neighbors(x, y, s.w, s.h);
  if (s.labels[y][x] > ns.filter(([x0, y0]) => s.flags[y0][x0]).length) return;
  s.undo.push([]);
  for (const [x0, y0] of ns) reveal(s, x0, y0, true, env);
}

function flag(s, x, y) {
  if (!(s.state === "PLAYING" && s.labels[y][x] === null)) return;
  if (s.unsure[y][x]) s.unsure[y][x] = false;
  else if (s.flags[y][x]) { s.flags[y][x] = false; s.unsure[y][x] = true; }
  else s.flags[y][x] = true;
}

function undo(s) {
  if (s.state !== "DEAD" || s.undo.length === 0) return; // the button only works after a loss
  for (const u of s.undo.pop()) {
    s.labels[u.y][u.x] = null;
    s.revealed--;
    s.flags[u.y][u.x] = u.flag;
    s.unsure[u.y][u.x] = u.unsure;
  }
  s.state = "PLAYING";
  s.mineMap = null;
  s.death = null;
  s.known = grid(s.w, s.h, null);
  recalc(s);
}

function wrongFlags(s) {
  const f = s.facts;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    if (!s.flags[y][x]) continue;
    const idx = f.index[y][x];
    if (idx !== null ? f.canSafe[idx] : f.outsideCanBeSafe) return true;
  }
  return false;
}

function hint(s) {
  if (s.state !== "PLAYING") return;
  const f = s.facts;
  s.hint = wrongFlags(s) ? MESSAGES.wrongFlag
    : f.boundary.length === 0 ? MESSAGES.anywhere
    : f.hasSafe ? MESSAGES.safe
    : f.hasNonDeadly ? MESSAGES.guess
    : MESSAGES.deadly;
  s.hintShown = true;
  s.hideAt.push(s.t + HINT_MS);
}

// one input: the action, then the clock moves by dt (a hint hides when any hint's timer runs out)
export function step(s, { dt, action }, env) {
  s.asked = [];
  if (action) {
    const { type, x, y } = action;
    // a cell action off the board does nothing (the original has no cell there to click)
    const on = x >= 0 && x < s.w && y >= 0 && y < s.h;
    if (type === "reveal" && on) reveal(s, x, y, false, env);
    else if (type === "flag" && on) flag(s, x, y);
    else if (type === "chord" && on) chord(s, x, y, env);
    else if (type === "undo") undo(s);
    else if (type === "hint") hint(s);
    else if (type === "new") newBoard(s, action);
  }
  const target = s.t + dt;
  if (s.hideAt.some((t) => t <= target)) s.hintShown = false;
  s.hideAt = s.hideAt.filter((t) => t > target);
  s.t = target;
}

const rows = (s, f) => Array.from({ length: s.h }, (_, y) => Array.from({ length: s.w }, (_, x) => f(x, y)).join(""));

export function statusText(s) {
  if (s.state === "WIN") return "You win!";
  if (s.state === "DEAD") return "You lose!";
  let n = 0;
  for (const r of s.flags) for (const v of r) if (v) n++;
  return `Mines: ${n}/${s.mines}`;
}

export function snapshot(s) {
  const f = s.facts;
  return {
    w: s.w, h: s.h, mines: s.mines,
    state: s.state,
    status: statusText(s),
    labels: rows(s, (x, y) => (s.labels[y][x] === null ? "." : String(s.labels[y][x]))),
    flags: rows(s, (x, y) => (s.flags[y][x] ? "F" : s.unsure[y][x] ? "?" : ".")),
    hints: rows(s, (x, y) => {
      const i = f.index[y][x];
      if (i === null) return ".";
      return f.canMine[i] && f.canSafe[i] ? "U" : f.canMine[i] ? "M" : "S";
    }),
    mineMap: s.mineMap ? rows(s, (x, y) => (s.mineMap[y][x] ? "*" : ".")) : null,
    death: s.death,
    canUndo: s.state === "DEAD",
    hint: s.hintShown ? s.hint : null,
    asked: s.asked.slice(),
  };
}
