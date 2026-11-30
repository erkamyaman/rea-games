// Snake: the rules of the snake game, as pure logic. No DOM, no real clock, no Math.random: the caller hands in
// `rng` (a function returning [0,1)) and calls step(input) once per input. The game keeps its own clock and timer
// queue, because the original moves the snake with a chain of timeouts and changes focus with another one, and it
// models where the keyboard focus is, because the original's keys only work where the focus lets them through.
// Written from games/snake/GAME.md (what the original does, observed and read), not copied.

export const T0 = 1000000; // the recording's clock starts here (ms)
export const CELL = 20; // px per cell in the original's layout (only used to size the board from the window)
export const MODES = [["Easy", 100], ["Medium", 75], ["Hard", 50], ["Impossible", 25], ["Rush", 110]];
export const START_SPEED = 80; // ms per move before any mode is chosen or any game is lost
export const GROW = 5;
export const RUSH_STEP = 5, RUSH_FLOOR = 30;
export const START = [2, 2]; // row, column of the snake's head at the start of every game
export const KEY = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, w: 87, a: 65, s: 83, d: 68, Space: 32, Enter: 13, Escape: 27, x: 88 };
const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3, NONE = -1;
const TURN = { 37: LEFT, 65: LEFT, 38: UP, 87: UP, 39: RIGHT, 68: RIGHT, 40: DOWN, 83: DOWN };
const STEP_ROW = [-1, 0, 1, 0], STEP_COL = [0, 1, 0, -1];
const MAX_TRIES = 20000;
// board states
export const WAITING = 0, READY = 1, PLAYING = 2;

// the board's size in cells (without the wall) for a window of width x height
export function boardSize(width, height) {
  const fit = (inner, edge) => Math.min(250 * CELL - (edge + (inner % CELL)), inner - (edge + (inner % CELL))) / CELL;
  return { cols: fit(width - 20, 2 * CELL), rows: fit(height - 20, 3 * CELL) };
}

export class Snake {
  constructor({ rng, viewport, clock0 = T0 }) {
    this.rng = rng;
    this.t = clock0;
    this.t0 = clock0;
    this.timers = []; // {due, seq, kind}
    this.seq = 0;
    const { rows, cols } = boardSize(viewport.width, viewport.height);
    this.rows = rows; this.cols = cols;
    this.mode = "Medium";
    this.speed = START_SPEED;
    this.best = 0;            // the saved high score
    this.shown = [1, 0];      // the "Length" and "Highscore" labels
    this.focus = "body";      // body, area (the board) or ok (the high score message's button)
    this.dialog = "welcome";  // welcome, died, won or null
    this.alert = null;        // the high score message: {text, then}
    this.welcomeKeys = true;  // the welcome dialog still listens for Space and Enter
    this.paused = false;
    this.board = WAITING;
    this.listener = "ready";  // what the board does with a key: "ready" (an arrow starts) or "play"
    // the snake: cells from head to tail; a cell not on the board yet is [-1, -1]
    this.body = [[START[0], START[1]]];
    this.dead = false;
    this.first = true;
    this.dir = NONE; this.last = RIGHT; this.queued = NONE;
    this.food = [-50, -50];
    this.layout();
    this.grid[START[0]][START[1]] = 1; // after the food: the food may be under the snake
  }

  // ---- the board
  layout() {
    this.grid = [];
    for (let r = 0; r < this.rows + 2; r++) {
      const row = [];
      for (let c = 0; c < this.cols + 2; c++) row.push(r === 0 || c === 0 || r === this.rows + 1 || c === this.cols + 1 ? 1 : 0);
      this.grid.push(row);
    }
    this.placeFood();
    this.listener = "ready";
  }
  placeFood() {
    const g = this.grid, [fr, fc] = this.food;
    if (g[fr] && g[fr][fc] === -1) g[fr][fc] = 0;
    let row = 0, col = 0, tries = 0;
    const maxRow = g.length - 1, maxCol = g[0].length - 1;
    while (g[row][col] !== 0) {
      row = Math.floor(this.rng() * maxRow) + 1;
      col = Math.floor(this.rng() * maxCol) + 1;
      if (++tries > MAX_TRIES) return false;
    }
    g[row][col] = -1;
    this.food = [row, col];
    return true;
  }
  reset() {
    if (this.dead) this.body = [[START[0], START[1]]];
    this.shown[0] = 1;
    this.layout();
    this.grid[START[0]][START[1]] = 1;
  }
  setPaused(v) { this.paused = v; }

  // ---- the timers
  after(ms, kind) { this.timers.push({ due: this.t + ms, seq: this.seq++, kind }); }
  advance(ms, late = false) {
    const target = this.t + ms;
    if (late) this.t = target;
    for (;;) {
      let best = -1;
      for (let i = 0; i < this.timers.length; i++) {
        const x = this.timers[i];
        if (x.due <= target && (best < 0 || x.due < this.timers[best].due || (x.due === this.timers[best].due && x.seq < this.timers[best].seq))) best = i;
      }
      if (best < 0) break;
      const x = this.timers.splice(best, 1)[0];
      if (x.due > this.t) this.t = x.due;
      if (x.kind === "go") this.go(); else this.focus = "area";
    }
    this.t = target;
  }

  // ---- the snake
  turn(d) {
    if (this.dir !== this.last) this.queued = d;
    if (Math.abs(d - this.last) !== 2 || this.first) { this.dir = d; this.first = false; }
  }
  arrow(code) {
    if (this.dead || this.paused) return;
    this.turn(TURN[code] ?? NONE);
  }
  go() {
    if (this.paused) { this.after(this.speed, "go"); return; }
    const g = this.grid, head = this.body[0], tail = this.body.pop();
    if (g[tail[0]] && g[tail[0]][tail[1]]) g[tail[0]][tail[1]] = 0;
    if (this.dir !== NONE) {
      this.last = this.dir;
      if (this.queued !== NONE) { this.dir = this.queued; this.queued = NONE; }
    }
    const next = [head[0] + STEP_ROW[this.last], head[1] + STEP_COL[this.last]];
    this.body.unshift(next);
    const v = g[next[0]][next[1]];
    if (v === 0) { g[next[0]][next[1]] = 1; this.after(this.speed, "go"); }
    else if (v > 0) { this.speed = MODES.find(([m]) => m === this.mode)[1]; this.end("died"); }
    else if (v === -1) {
      g[next[0]][next[1]] = 1;
      if (!this.eat()) { this.end("won"); return; }
      this.after(this.speed, "go");
    }
  }
  eat() {
    for (let i = 0; i < GROW; i++) this.body.push([-1, -1]);
    this.shown[0] = this.body.length;
    if (this.body.length > this.best) this.shown[1] = this.body.length;
    if (!this.placeFood()) return false;
    if (this.mode === "Rush" && this.speed > RUSH_FLOOR) this.speed -= RUSH_STEP;
    return true;
  }
  end(how) {
    this.dead = true;
    const was = this.best, len = this.body.length;
    if (len > was) {
      this.best = len;
      this.alert = { text: `Congratulations! You have beaten your previous high score, which was ${was}.`, then: how, was };
      this.focus = "ok";
      return;
    }
    this.show(how);
  }
  show(how) { this.dialog = how; this.board = WAITING; }

  // ---- what a person can do
  closeAlert() {
    if (!this.alert) return;
    const then = this.alert.then;
    this.alert = null;
    this.focus = "body";
    this.show(then);
  }
  startFromWelcome() {
    this.welcomeKeys = false;
    this.dialog = null;
    this.board = READY;
    this.focus = "area";
  }
  playAgain() {
    this.dialog = null;
    this.reset();
    this.board = READY;
    this.focus = "area";
  }
  // a click on a button that is not showing does nothing (the recording only clicks visible ones)
  click(which) {
    if (!["play", "again", "ok"].includes(which)) throw new Error("no button " + which);
    if (which === "play" && this.dialog === "welcome") this.startFromWelcome();
    else if (which === "again" && !this.alert && (this.dialog === "died" || this.dialog === "won")) this.playAgain();
    else if (which === "ok" && this.alert) this.closeAlert();
  }
  setMode(m) {
    const found = MODES.find(([n]) => n === m);
    if (!found) throw new Error("no mode " + m);
    this.mode = m;
    this.speed = found[1];
    this.after(10, "focus");
  }
  keyDown(name) {
    const code = KEY[name];
    if (code === undefined) throw new Error("no key " + name);
    if (this.focus === "ok") { if (code === 13) this.closeAlert(); return; } // Enter clicks the focused button
    if (this.focus !== "area") return;
    if (this.listener === "ready") {
      if (this.board !== READY || TURN[code] === undefined) return;
      this.listener = "play";
      this.dead = false; this.first = true; this.queued = NONE;
      this.arrow(code);
      this.board = PLAYING;
      this.go();
      return;
    }
    if (code === 32 && this.board !== WAITING) this.setPaused(!this.paused);
    this.arrow(code);
  }
  keyUp(name) {
    const code = KEY[name];
    if (code === undefined) throw new Error("no key " + name);
    const start = code === 32 || code === 13;
    // listening on the whole window, before the key reaches what has focus: the end dialogs, then the message
    if (start && this.board === WAITING && (this.dialog === "died" || this.dialog === "won") && this.focus !== "ok") this.playAgain();
    if (this.alert && (start || code === 27)) this.closeAlert();
    // after it: the board swallows keys let go on it, so only a key let go elsewhere reaches the welcome dialog
    if (start && this.welcomeKeys && this.focus === "body") this.startFromWelcome();
  }
  step({ dt, keys = [], late = false, mode, click }) {
    if (mode !== undefined) this.setMode(mode);
    if (click !== undefined) this.click(click);
    for (const k of keys) { if (k[0] === "+") this.keyDown(k.slice(1)); else this.keyUp(k.slice(1)); }
    this.advance(dt, late);
  }

  snapshot() {
    const grid = [];
    // the grid as built: a window over 5,000 px can give a fractional size, and then the loops that build it decide
    for (let r = 1; r < this.grid.length - 1; r++) {
      let line = "";
      for (let c = 1; c < this.grid[r].length - 1; c++) { const v = this.grid[r][c]; line += v === 0 ? "." : v === 1 ? "#" : v === -1 ? "*" : "?"; }
      grid.push(line);
    }
    return {
      board: this.board, paused: this.paused, speed: this.speed, mode: this.mode,
      length: this.body.length, body: this.body.map((p) => [p[0], p[1]]),
      food: [this.food[0], this.food[1]],
      grid,
      dialog: this.dialog, alert: this.alert ? this.alert.text : null, focus: this.focus,
      shown: [this.shown[0], this.shown[1]],
      best: this.best,
      timers: this.timers.map((x) => x.due - this.t0).sort((p, q) => p - q),
    };
  }
}
