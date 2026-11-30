// What the revealed numbers allow. Written from games/cruel-mines/GAME.md ("The facts"): no SAT solver, an exact
// count over the boundary instead. The boundary is every hidden cell next to a revealed one; the rest of the
// hidden cells are "outside". A layout is a set of boundary mines that gives every revealed cell its number and
// leaves between `lo` and `hi` mines on the boundary (lo = mines - outside cells, hi = mines).
//
// Boundary cells split into groups that share no number. For each group, `counts` walks its cells in order and
// returns the set of mine totals the group can have (a BigInt bitmask: bit k set = k mines is possible), keeping
// only the needs of the numbers still open, so equal partial states are counted once.

const bit = (k) => 1n << BigInt(k);

function sumset(a, b) {
  let out = 0n;
  for (let k = 0; a >> BigInt(k); k++) if ((a >> BigInt(k)) & 1n) out |= b << BigInt(k);
  return out;
}

const anyIn = (mask, lo, hi) => {
  if (hi < lo) return false;
  if (lo < 0) lo = 0;
  return ((mask >> BigInt(lo)) & (bit(hi - lo + 1) - 1n)) !== 0n;
};

function* around(x, y, w, h) {
  for (let y0 = Math.max(y - 1, 0); y0 < Math.min(y + 2, h); y0++)
    for (let x0 = Math.max(x - 1, 0); x0 < Math.min(x + 2, w); x0++) if (x0 !== x || y0 !== y) yield [x0, y0];
}

export function neighbors(x, y, w, h) { return [...around(x, y, w, h)]; }

// one group: cells (boundary ids, in walking order) and the numbers that touch them
function makeGroup(cellIds, numbers) {
  const pos = new Map(cellIds.map((id, i) => [id, i]));
  const nums = numbers.map((n) => {
    const ps = n.cells.map((id) => pos.get(id)).sort((a, b) => a - b);
    return { need: n.need, ps, first: ps[0], last: ps[ps.length - 1] };
  });
  const at = cellIds.map(() => []); // numbers each position takes part in
  nums.forEach((n, j) => { for (const p of n.ps) at[p].push(j); });
  const open = cellIds.map((_, i) => nums.map((n, j) => (n.first < i && i <= n.last ? j : -1)).filter((j) => j >= 0));
  const leftAfter = (j, i) => nums[j].ps.filter((p) => p > i).length;
  const left = nums.map((n, j) => cellIds.map((_, i) => leftAfter(j, i)));
  return { cellIds, nums, at, open, left, size: cellIds.length };
}

// the totals the group can reach from position i on, with `fix` = [position, value] or null
function counts(g, fix) {
  const memo = new Map();
  const need = g.nums.map((n) => n.need);
  const go = (i) => {
    if (i === g.size) return 1n;
    const key = i + ":" + g.open[i].map((j) => need[j]).join(",");
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let out = 0n;
    for (const v of [0, 1]) {
      if (fix && fix[0] === i && fix[1] !== v) continue;
      let ok = true;
      for (const j of g.at[i]) {
        const n = need[j] - v;
        if (n < 0 || n > g.left[j][i]) { ok = false; break; }
      }
      if (!ok) continue;
      for (const j of g.at[i]) need[j] -= v;
      const rest = go(i + 1);
      for (const j of g.at[i]) need[j] += v;
      if (v) out |= rest << 1n; else out |= rest;
    }
    memo.set(key, out);
    return out;
  };
  const total = go(0);
  return { total, memo, need, go };
}

// the board's facts: boundary, outside count, and for each boundary cell whether some layout leaves it safe
// (canSafe) and whether some layout puts a mine there (canMine)
export function analyze(w, h, labels, mines) {
  const boundary = [];
  const index = labels.map((r) => r.map(() => null));
  let revealed = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (labels[y][x] === null) continue;
    revealed++;
    for (const [x0, y0] of around(x, y, w, h)) if (labels[y0][x0] === null && index[y0][x0] === null) { index[y0][x0] = boundary.length; boundary.push([x0, y0]); }
  }
  const outside = w * h - revealed - boundary.length;
  const lo = mines - outside, hi = mines;

  // numbers with at least one hidden neighbour, and the groups they link
  const numbers = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (labels[y][x] === null) continue;
    const cells = [];
    for (const [x0, y0] of around(x, y, w, h)) if (index[y0][x0] !== null) cells.push(index[y0][x0]);
    if (cells.length) numbers.push({ need: labels[y][x], cells });
  }
  const byCell = boundary.map(() => []);
  numbers.forEach((n, k) => { for (const c of n.cells) byCell[c].push(k); });
  const groupOf = boundary.map(() => -1);
  const groups = [];
  for (let s = 0; s < boundary.length; s++) {
    if (groupOf[s] !== -1) continue;
    const gi = groups.length, cells = [s], nums = new Set();
    groupOf[s] = gi;
    for (let q = 0; q < cells.length; q++) for (const k of byCell[cells[q]]) {
      nums.add(k);
      for (const c of numbers[k].cells) if (groupOf[c] === -1) { groupOf[c] = gi; cells.push(c); }
    }
    groups.push(makeGroup(cells, [...nums].map((k) => numbers[k])));
  }
  const full = groups.map((g) => counts(g, null).total);
  // totals of every group but one: prefix and suffix sums
  const pre = [1n], suf = [];
  for (let i = 0; i < groups.length; i++) pre.push(sumset(pre[i], full[i]));
  suf[groups.length] = 1n;
  for (let i = groups.length - 1; i >= 0; i--) suf[i] = sumset(full[i], suf[i + 1]);
  const others = groups.map((_, i) => sumset(pre[i], suf[i + 1]));
  const all = pre[groups.length];

  const posIn = boundary.map(() => -1);
  groups.forEach((g) => g.cellIds.forEach((id, p) => { posIn[id] = p; }));
  const fixed = (id, v) => { const gi = groupOf[id]; return sumset(counts(groups[gi], [posIn[id], v]).total, others[gi]); };

  const canSafe = boundary.map((_, id) => anyIn(fixed(id, 0), lo, hi));
  const canMine = boundary.map((_, id) => anyIn(fixed(id, 1), lo, hi));

  return {
    w, h, mines, boundary, index, outside, lo, hi, canSafe, canMine,
    hasSafe: canMine.some((m) => !m),
    hasNonDeadly: canSafe.some((s) => s),
    // no layout leaves fewer than `mines` on the boundary (so nothing is left for the outside)
    outsideIsSafe: !anyIn(all, lo, hi - 1),
    outsideCanBeSafe: lo < 0 || anyIn(all, lo + 1, hi),
    // one layout for a question, picked with `rng` (the play page: the recordings bring their own)
    pick(ask, x, y, rng) { return pick(this, groups, full, groupOf, posIn, ask, x, y, rng); },
  };
}

// the range of boundary totals and the cell (if any) a question fixes
export function question(a, ask, x, y) {
  if (ask === "safe") return { lo: a.lo, hi: a.hi, fix: [a.index[y][x], 0] };
  if (ask === "mine") return { lo: a.lo, hi: a.hi, fix: [a.index[y][x], 1] };
  if (ask === "outsideEmpty") return { lo: a.boundary.length ? a.lo + 1 : a.lo, hi: a.hi, fix: null };
  return { lo: a.lo, hi: a.hi - 1, fix: null }; // outsideMine
}

// does a recorded layout (cells holding mines) answer the question on this board?
export function fits(a, labels, ask, x, y, cells) {
  const { lo, hi, fix } = question(a, ask, x, y);
  const set = new Set();
  for (const [cx, cy] of cells) {
    if (!(cy >= 0 && cy < a.h && cx >= 0 && cx < a.w) || a.index[cy][cx] === null) return false;
    set.add(a.index[cy][cx]);
  }
  if (set.size !== cells.length || set.size < lo || set.size > hi) return false;
  if (fix && set.has(fix[0]) !== (fix[1] === 1)) return false;
  for (let yy = 0; yy < a.h; yy++) for (let xx = 0; xx < a.w; xx++) {
    if (labels[yy][xx] === null) continue;
    let n = 0;
    for (const [x0, y0] of around(xx, yy, a.w, a.h)) if (a.index[y0][x0] !== null && set.has(a.index[y0][x0])) n++;
    const hidden = neighbors(xx, yy, a.w, a.h).some(([x0, y0]) => a.index[y0][x0] !== null);
    if (hidden && n !== labels[yy][xx]) return false;
  }
  return true;
}

// Reads recorded layouts back in order (the runner and the play page's replay hook share it). Each one is used only
// if it answers the question this port asked and fits the board by this port's rules; otherwise the port goes on with
// a layout of its own (picked with a fixed generator, not from the tape) and says so in the traced question, so a wrong
// rule shows up as a trace difference instead of a crash. `labels()` gives the board's current labels.
export function recordedLayouts(shapes, labels) {
  let used = 0;
  const own = (ask, facts, x, y, note) => ({ cells: facts.pick(ask, x, y, () => 0) ?? [], note });
  return {
    used: () => used,
    layout(ask, facts, x, y) {
      const rec = shapes[used];
      if (!rec) return own(ask, facts, x, y, "no recorded layout left");
      used++;
      if (rec.ask !== ask) return own(ask, facts, x, y, null); // the traced question already differs
      if (!fits(facts, labels(), ask, x, y, rec.mines)) return own(ask, facts, x, y, "the recorded layout does not fit this board");
      return { cells: rec.mines, note: null };
    },
  };
}

function pick(a, groups, full, groupOf, posIn, ask, x, y, rng) {
  const { lo, hi, fix } = question(a, ask, x, y);
  const runs = groups.map((g, gi) => counts(g, fix && groupOf[fix[0]] === gi ? [posIn[fix[0]], fix[1]] : null));
  const reach = runs.map((r) => r.total);
  const suf = [];
  suf[groups.length] = 1n;
  for (let i = groups.length - 1; i >= 0; i--) suf[i] = sumset(reach[i], suf[i + 1]);
  const choose = (opts) => opts[Math.floor(rng() * opts.length)];
  const totals = [];
  for (let t = Math.max(lo, 0); t <= hi; t++) if ((suf[0] >> BigInt(t)) & 1n) totals.push(t);
  if (!totals.length) return null;
  let left = choose(totals);
  const out = [];
  groups.forEach((g, gi) => {
    const opts = [];
    for (let k = 0; k <= g.size && k <= left; k++) if (((reach[gi] >> BigInt(k)) & 1n) && ((suf[gi + 1] >> BigInt(left - k)) & 1n)) opts.push(k);
    let want = choose(opts);
    left -= want;
    // walk the group's cells, keeping a value only when the rest can still reach the wanted total
    const f = fix && groupOf[fix[0]] === gi ? [posIn[fix[0]], fix[1]] : null;
    const memoRun = runs[gi];
    for (let i = 0; i < g.size; i++) {
      const vals = [];
      for (const v of [0, 1]) {
        if (f && f[0] === i && f[1] !== v) continue;
        let ok = v <= want;
        for (const j of g.at[i]) { const n = memoRun.need[j] - v; if (n < 0 || n > g.left[j][i]) ok = false; }
        if (!ok) continue;
        for (const j of g.at[i]) memoRun.need[j] -= v;
        const rest = memoRun.go(i + 1);
        for (const j of g.at[i]) memoRun.need[j] += v;
        if ((rest >> BigInt(want - v)) & 1n) vals.push(v);
      }
      const v = choose(vals);
      for (const j of g.at[i]) memoRun.need[j] -= v;
      want -= v;
      if (v) out.push(a.boundary[g.cellIds[i]]);
    }
  });
  return out;
}
