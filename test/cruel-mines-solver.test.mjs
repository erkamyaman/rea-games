// Run with: npm test
// Checks the Cruel Mines port's own solver (games/cruel-mines/ports/web/solver.mjs) against brute force on small
// boards: every mine placement that fits the revealed numbers is listed, and the facts the game decides with
// (which cells may be safe or a mine, whether the cells off the boundary are safe) must agree with that list.
// The recordings only reach the boards the bots played; this reaches odd ones too.
import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32 } from "../lib/rng.mjs";
import { analyze, fits, neighbors } from "../games/cruel-mines/ports/web/solver.mjs";

// a consistent board: mines placed at random, some safe cells revealed with their true numbers
function board(r) {
  const w = 1 + Math.floor(r() * 4), h = 1 + Math.floor(r() * 4), n = w * h;
  if (n < 2) return null;
  const mines = 1 + Math.floor(r() * (n - 1));
  const cells = [...Array(n).keys()].sort(() => r() - 0.5);
  const mine = new Set(cells.slice(0, mines));
  const labels = Array.from({ length: h }, () => Array(w).fill(null));
  for (let i = 0; i < n; i++) {
    if (mine.has(i) || r() < 0.5) continue;
    const x = i % w, y = Math.floor(i / w);
    labels[y][x] = neighbors(x, y, w, h).filter(([a, b]) => mine.has(b * w + a)).length;
  }
  return { w, h, mines, labels };
}

// every placement of `mines` mines on the hidden cells that gives each revealed cell its number
function placements({ w, h, mines, labels }) {
  const hidden = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (labels[y][x] === null) hidden.push([x, y]);
  const out = [];
  for (let m = 0; m < 1 << hidden.length; m++) {
    let k = 0;
    for (let b = m; b; b &= b - 1) k++;
    if (k !== mines) continue;
    const at = new Set(hidden.filter((_, i) => (m >> i) & 1).map(([x, y]) => y * w + x));
    let ok = true;
    for (let y = 0; y < h && ok; y++) for (let x = 0; x < w && ok; x++)
      if (labels[y][x] !== null && neighbors(x, y, w, h).filter(([a, b]) => at.has(b * w + a)).length !== labels[y][x]) ok = false;
    if (ok) out.push(at);
  }
  return out;
}

test("cruel-mines solver: the facts agree with brute force on 400 small boards", () => {
  const r = mulberry32(42);
  let checked = 0;
  for (let t = 0; t < 400; t++) {
    const b = board(r);
    if (!b) continue;
    const a = analyze(b.w, b.h, b.labels, b.mines);
    const all = placements(b);
    assert.ok(all.length > 0);
    a.boundary.forEach(([x, y], i) => {
      const k = y * b.w + x;
      assert.equal(a.canSafe[i], all.some((p) => !p.has(k)), `canSafe ${x},${y}`);
      assert.equal(a.canMine[i], all.some((p) => p.has(k)), `canMine ${x},${y}`);
    });
    const outside = [];
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (b.labels[y][x] === null && a.index[y][x] === null) outside.push(y * b.w + x);
    if (a.boundary.length && outside.length) {
      assert.equal(a.outsideIsSafe, all.every((p) => outside.every((k) => !p.has(k))), "outsideIsSafe");
      assert.equal(a.outsideCanBeSafe, all.some((p) => outside.some((k) => !p.has(k))), "outsideCanBeSafe");
    }
    checked++;
  }
  assert.ok(checked > 300, `only ${checked} boards`);
});

test("cruel-mines solver: a picked layout always answers its question, and a wrong one is refused", () => {
  const r = mulberry32(7);
  for (let t = 0; t < 300; t++) {
    const b = board(r);
    if (!b) continue;
    const a = analyze(b.w, b.h, b.labels, b.mines);
    a.boundary.forEach(([x, y], i) => {
      for (const [ask, may] of [["safe", a.canSafe[i]], ["mine", a.canMine[i]]]) {
        const cells = a.pick(ask, x, y, r);
        if (!may) { assert.equal(cells, null, `${ask} at ${x},${y} is impossible`); continue; }
        assert.ok(fits(a, b.labels, ask, x, y, cells), `${ask} at ${x},${y}`);
        assert.equal(fits(a, b.labels, ask === "safe" ? "mine" : "safe", x, y, cells), false);
      }
    });
    if (a.boundary.length) {
      // a layout with a cell off the boundary, or one cell twice, never fits
      const any = a.pick("safe", ...a.boundary[0], r) ?? a.pick("mine", ...a.boundary[0], r);
      assert.equal(fits(a, b.labels, "safe", ...a.boundary[0], [...any, [-1, 0]]), false);
      if (any.length) assert.equal(fits(a, b.labels, "mine", ...any[0], [...any, any[0]]), false);
    }
  }
});
