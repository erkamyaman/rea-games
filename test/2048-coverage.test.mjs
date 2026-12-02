// Run with: npm test
// analyze() in games/2048/record.mjs counts what a case reaches from its trace, inputs and tape alone. Checked on a
// tiny case played by the original (a move that changes nothing, a merge, a restart) and on hand-written traces for
// the counts that need a rare board (a 4 into the last free cell, a win kept playing).
import test from "node:test";
import assert from "node:assert/strict";
import { analyze, runOriginal } from "../games/2048/record.mjs";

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

test("a 4 into the last free cell is counted, read from the tape's value draw", () => {
  const before = [[2, 4, 8, 16], [32, 64, 128, 256], [2, 4, 8, 16], [32, 64, 0, 0]];
  const after = [[2, 4, 8, 16], [32, 64, 128, 256], [2, 4, 8, 16], [32, 64, 4, 8]];
  const trace = [state(before), state(after)];
  const c = analyze(trace, [{ t: "move", d: 2 }], [0.95, 0.3], { initial: {} });
  assert.deepEqual([c.spawns, c.fours, c.spawnsIntoLastCell, c.foursIntoLastCell], [1, 1, 1, 1]);
});

test("a win, then keep playing, then game over", () => {
  const g = [[2048, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const trace = [state(g), state(g, { won: true, terminated: true }), state(g, { won: true }), state(g, { won: true, over: true, terminated: true })];
  const inputs = [{ t: "move", d: 0 }, { t: "keep" }, { t: "move", d: 0 }];
  // both moves change the state, so each added a tile: two value/place pairs, both 2s
  const c = analyze(trace, inputs, [0.1, 0.5, 0.2, 0.5], { initial: {} });
  assert.deepEqual([c.wins, c.winsKept, c.keeps, c.gamesOver, c.maxTile, c.spawns, c.fours], [1, 1, 1, 1, 2048, 2, 0]);
});

test("a tape that does not match the tiles added is refused", () => {
  const g = [[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  assert.throws(() => analyze([state(g)], [], [0.5, 0.5], { initial: {} }), /tiles were added/);
  assert.throws(() => analyze([state(g)], [], [0.5], { initial: {} }), /value\/place pairs/);
});
