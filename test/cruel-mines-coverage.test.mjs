// Run with: npm test
// The coverage summary is derived from every recorded input, not maintained by hand.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { analyze } from "../games/cruel-mines/record.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const casesDir = path.join(root, "games", "cruel-mines", "cases");

test("cruel-mines coverage reports the smallest and largest recorded boards", () => {
  let boards = 0;
  let smallest = null;
  let largest = null;
  const boardSizes = new Set();
  for (const file of fs.readdirSync(casesDir).filter((name) => name.endsWith(".json.gz")).sort()) {
    const packed = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(casesDir, file))));
    const coverage = analyze(packed.trace, packed.inputs);
    for (const { action } of packed.inputs) if (action?.type === "new") boardSizes.add(`${action.w}x${action.h}`);
    boards += coverage.boards;
    if (coverage.smallestBoard) {
      const area = coverage.smallestBoard.w * coverage.smallestBoard.h;
      if (!smallest || area < smallest.w * smallest.h) smallest = coverage.smallestBoard;
    }
    if (coverage.largestBoard) {
      const area = coverage.largestBoard.w * coverage.largestBoard.h;
      if (!largest || area > largest.w * largest.h) largest = coverage.largestBoard;
    }
  }
  assert.equal(boards, 41);
  assert.deepEqual(smallest, { w: 2, h: 1 });
  assert.deepEqual(largest, { w: 30, h: 30 });
  for (const size of ["2x1", "7x1", "1x6"]) assert.ok(boardSizes.has(size), `missing edge board ${size}`);
});

test("cruel-mines coverage picks boards by area and leaves the range empty with no new board", () => {
  const st = (state) => ({ state, asked: [], hint: null, hints: [".", "."], w: 2 });
  const trace = [st("PLAYING"), st("PLAYING"), st("PLAYING"), st("PLAYING")];
  const coverage = analyze(trace, [
    { action: { type: "new", w: 1, h: 6, mines: 3 } },
    { action: { type: "new", w: 4, h: 2, mines: 2 } },
    { action: { type: "new", w: 3, h: 3, mines: 4 } },
  ]);
  assert.deepEqual([coverage.boards, coverage.smallestBoard, coverage.largestBoard], [3, { w: 1, h: 6 }, { w: 3, h: 3 }]);
  const none = analyze([st("PLAYING"), st("WIN")], [{ action: { type: "reveal", x: 0, y: 0 } }]);
  assert.deepEqual([none.boards, none.smallestBoard, none.largestBoard], [0, null, null]);
});
