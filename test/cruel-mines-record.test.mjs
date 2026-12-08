// Run with: npm test
// analyze() in games/cruel-mines/record.mjs counts what a case reaches from its trace and inputs alone. These
// cases cover the smallest/largest board tracking added for issue #290: every "new" board is measured and
// the one-row and one-column edge boards are reported.
import test from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../games/cruel-mines/record.mjs";

// a cruel-mines trace state; only the fields analyze() reads for "new" actions are needed here
const st = (state, extra = {}) => ({ state, asked: [], hint: null, hints: [".", "."], w: 2, ...extra });

test("analyze reports the smallest and largest board from the new-board actions", () => {
  const trace = [st("PLAYING"), st("PLAYING"), st("PLAYING"), st("PLAYING")];
  const inputs = [
    { action: { type: "new", w: 7, h: 1, mines: 2 } },
    { action: { type: "new", w: 2, h: 1, mines: 1 } },
    { action: { type: "new", w: 30, h: 30, mines: 99 } },
  ];
  const c = analyze(trace, inputs);
  assert.equal(c.boards, 3);
  assert.equal(c.smallestBoard, "2 x 1");
  assert.equal(c.largestBoard, "30 x 30");
});

test("analyze leaves smallest and largest null when no new board was recorded", () => {
  const trace = [st("PLAYING"), st("WIN")];
  const inputs = [{ action: { type: "reveal", x: 0, y: 0 } }];
  const c = analyze(trace, inputs);
  assert.equal(c.boards, 0);
  assert.equal(c.smallestBoard, null);
  assert.equal(c.largestBoard, null);
});

test("analyze tracks smallest and largest by area across several boards", () => {
  const trace = [st("PLAYING"), st("PLAYING"), st("PLAYING"), st("PLAYING")];
  const inputs = [
    { action: { type: "new", w: 1, h: 6, mines: 3 } },
    { action: { type: "new", w: 4, h: 2, mines: 2 } },
    { action: { type: "new", w: 3, h: 3, mines: 4 } },
  ];
  const c = analyze(trace, inputs);
  assert.equal(c.smallestBoard, "1 x 6");
  assert.equal(c.largestBoard, "3 x 3");
});
