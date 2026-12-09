// Run with: npm test
// analyze() in games/snake/record.mjs counts what a case reaches from its trace and inputs alone. These cases
// cover the "ended with no message" count added for issue #288: a game that ends in the high-score message is
// not counted, a game that ends in a dialog (for example "play again") with no message is.
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../games/snake/record.mjs";

// a snake state: board 0 = not ready, 1 = ready, 2 = playing. The grid has no food on it, and the
// head stays inside so wall/self death accounting is untouched by these cases.
const st = (board, extra = {}) => ({
  grid: [[".", ".", "."], [".", ".", "."], [".", ".", "."]],
  body: [[1, 1]],
  length: 1,
  speed: 1,
  paused: false,
  focus: "body",
  alert: null,
  dialog: null,
  board,
  ...extra,
});

test("a game that ends with the high-score message is not an ended-with-no-message game", () => {
  const trace = [st(0), st(2), st(2, { alert: "hs" })];
  const inputs = [{ keys: [] }, { keys: [] }];
  const c = analyze(trace, inputs);
  assert.equal(c.games, 1);
  assert.equal(c.endedNoMessage, 0);
});

test("a game that ends with a dialog and no message counts as ended with no message", () => {
  const trace = [st(0), st(2), st(2, { dialog: "again" })];
  const inputs = [{ keys: [] }, { keys: [] }];
  const c = analyze(trace, inputs);
  assert.equal(c.games, 1);
  assert.equal(c.endedNoMessage, 1);
});

test("across two games, only the game that ends in a dialog with no message counts", () => {
  const trace = [st(0), st(2), st(2, { alert: "hs" }), st(0, { alert: "hs" }), st(2), st(2, { dialog: "again" })];
  const inputs = [{ keys: [] }, { keys: [] }, { keys: [] }, { keys: [] }, { keys: [] }];
  const c = analyze(trace, inputs);
  assert.equal(c.games, 2);
  assert.equal(c.endedNoMessage, 1);
});
