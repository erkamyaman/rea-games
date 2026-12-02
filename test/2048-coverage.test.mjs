// Run with: npm test
// analyze() in games/2048/record.mjs counts what a case reaches from its trace, inputs and tape alone. Every case here
// is played by the original from a hand-made board: a move that changes nothing, a merge and a restart; a 4 into the
// last free cell; a win kept playing; a board that fills up. Only the tape-mismatch check uses a written trace.
import test from "node:test";
import assert from "node:assert/strict";
import { analyze, buildCases, runOriginal } from "../games/2048/record.mjs";

// grid.cells[x][y], as the original stores it
const board = (cols) => ({ grid: { size: 4, cells: cols.map((col, x) => col.map((v, y) => (v ? { position: { x, y }, value: v } : null))) }, score: 0, over: false, won: false, keepPlaying: false });
const state = (grid, extra = {}) => ({ grid, score: 0, over: false, won: false, terminated: false, best: 0, ...extra });

test("a move that changes nothing, a merge and a restart, played by the original", () => {
  // two 2s in the first column: left changes nothing, up merges them
  const initial = board([[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  const inputs = [{ t: "move", d: 3 }, { t: "move", d: 0 }, { t: "restart" }];
  const { tape, trace } = runOriginal({ seed: 7, initial, inputs });
  const c = analyze(trace, inputs, tape, { initial });
  assert.equal(c.moves, 2);
  assert.equal(c.movesUnchanged, 1);
  assert.equal(c.restarts, 1);
  // the saved board is restored, not started; the restart starts a game
  assert.deepEqual([c.games, c.restored], [1, 1]);
  assert.equal(c.gamesOver, 0);
  assert.equal(c.wins, 0);
  assert.equal(c.maxScore, 4);
  assert.ok(c.maxTile >= 4);
  // one tile after the merge, two after the restart; the saved board was restored without new tiles
  assert.equal(c.spawns, 3);
  assert.equal(c.fours, [0, 2, 4].filter((i) => tape[i] >= 0.9).length);
  assert.equal(c.maxFreeAtMoveSpawn, 15);
});

test("a game started fresh counts its two first tiles", () => {
  const inputs = [{ t: "move", d: 0 }];
  const { tape, trace } = runOriginal({ seed: 3, inputs });
  const c = analyze(trace, inputs, tape);
  assert.deepEqual([c.games, c.restored], [1, 0]);
  assert.equal(c.spawns, tape.length / 2);
  assert.ok(c.spawns === 2 || c.spawns === 3);
});

// the first seed whose play by the original passes `ok`
function played(initial, inputs, ok) {
  for (let seed = 1; seed < 500; seed++) {
    const r = runOriginal({ seed, initial, inputs });
    if (ok(r)) return r;
  }
  throw new Error("no seed below 500 gives the wanted play");
}

test("a 4 into the last free cell is counted, read from the tape's value draw", () => {
  // every column is full with no equal neighbours, except the last: down slides its 32 one cell, leaving one free
  const initial = board([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [32, 0, 64, 8]]);
  const inputs = [{ t: "move", d: 2 }];
  const { tape, trace } = played(initial, inputs, (r) => r.tape[0] >= 0.9);
  assert.deepEqual(trace[1].grid[3], [4, 32, 64, 8], "the 4 went into the one free cell");
  const c = analyze(trace, inputs, tape, { initial });
  assert.deepEqual([c.spawns, c.fours, c.spawnsIntoLastCell, c.foursIntoLastCell, c.maxFreeAtMoveSpawn], [1, 1, 1, 1, 1]);
});

test("a win, then keep playing, played by the original", () => {
  // one merge from 2048: up joins the two 1024s
  const initial = board([[1024, 1024, 0, 0], [2, 4, 8, 16], [32, 64, 128, 256], [0, 0, 0, 0]]);
  const inputs = [{ t: "move", d: 0 }, { t: "move", d: 1 }, { t: "keep" }, { t: "move", d: 1 }];
  const { tape, trace } = runOriginal({ seed: 1, initial, inputs });
  assert.equal(trace[1].won, true);
  const c = analyze(trace, inputs, tape, { initial });
  assert.deepEqual([c.wins, c.winsKept, c.keeps, c.maxTile], [1, 1, 1, 2048]);
  // the move after the win, before keep playing, does nothing: the game has ended for now
  assert.equal(c.movesAfterEnd, 1);
  assert.equal(c.spawns, tape.length / 2);
});

test("a board that fills up ends in game over, played by the original", () => {
  // the recorder's own case: a nearly full board whose moves fill it until nothing can merge, then a restart
  const k = buildCases().find((x) => x.name === "board-fills-then-over");
  const { tape, trace } = runOriginal(k);
  const c = analyze(trace, k.inputs, tape, { initial: k.initial });
  assert.equal(c.gamesOver, 1);
  assert.equal(c.restarts, 1);
  assert.ok(c.spawnsIntoLastCell >= 1, "the move that ends the game fills the last free cell");
  assert.equal(c.spawns, tape.length / 2);
});

test("a tape that does not match the tiles added is refused", () => {
  const g = [[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  assert.throws(() => analyze([state(g)], [], [0.5, 0.5], { initial: {} }), /tiles were added/);
  assert.throws(() => analyze([state(g)], [], [0.5], { initial: {} }), /value\/place pairs/);
});
