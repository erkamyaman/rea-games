// Run with: npm test
// The Rocks port's sine and cosine must be correctly rounded, like the browser the game was recorded in (Node's own
// Math.sin and Math.cos are not: see docs/pitfalls.md). Checked here against an exact reference: the series summed in
// BigInt fixed point with 240 fractional bits, then rounded to the nearest double.
import test from "node:test";
import assert from "node:assert/strict";
import { sin, cos } from "../games/rocks/ports/web/rocks.mjs";

const F = 240n, ONE = 1n << F;
function toFixed(x) {
  const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, x);
  const hi = v.getUint32(0), lo = v.getUint32(4), e = (hi >>> 20) & 0x7ff;
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  if (e) m |= 1n << 52n;
  const sh = BigInt(e ? e - 1075 : -1074) + F;
  const r = sh >= 0n ? m << sh : m >> -sh;
  return hi >>> 31 ? -r : r;
}
function nearest(v) {
  if (v === 0n) return 0;
  const neg = v < 0n; if (neg) v = -v;
  const shift = v.toString(2).length - 53;
  let m = shift > 0 ? v >> BigInt(shift) : v << BigInt(-shift);
  if (shift > 0) {
    const rem = v - (m << BigInt(shift)), half = 1n << BigInt(shift - 1);
    if (rem > half || (rem === half && (m & 1n))) m += 1n;
  }
  const r = Number(m) * 2 ** (shift - Number(F));
  return neg ? -r : r;
}
function exact(x, odd) {
  const xf = toFixed(x), x2 = (xf * xf) >> F;
  let term = odd ? xf : ONE, sum = term;
  for (let k = odd ? 1n : 0n; term !== 0n; k += 2n) { term = -((term * x2) >> F) / ((k + 1n) * (k + 2n)); sum += term; }
  return nearest(sum);
}

test("sin and cos are the nearest doubles to the true values, over the angles the game uses", () => {
  const xs = [];
  let a = 7;
  for (let i = 0; i < 3000; i++) { a = (a * 1103515245 + 12345) % 2147483648; xs.push(((a / 2147483648) * 450 - 90) * Math.PI / 180); }
  for (let d = -90; d <= 360; d += 1.5) xs.push((d * Math.PI) / 180);
  xs.push(Math.PI, Math.PI / 2, 2 * Math.PI, -Math.PI / 2, 1e-10);
  let wrong = 0;
  for (const x of xs) if (sin(x) !== exact(x, true) || cos(x) !== exact(x, false)) wrong++;
  assert.equal(wrong, 0);
});

test("sin and cos keep their signs and exact points", () => {
  assert.equal(sin(0), 0);
  assert.ok(Object.is(sin(-0), -0));
  assert.equal(cos(0), 1);
  assert.equal(sin(Math.PI / 2), 1);
  assert.equal(cos(Math.PI), -1);
  assert.equal(sin(Math.PI), 1.2246467991473532e-16);
});
