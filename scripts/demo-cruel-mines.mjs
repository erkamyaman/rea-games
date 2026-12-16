// Renders the hero GIF for Cruel Mines: the ORIGINAL (originals/cruel-mines, driven by games/cruel-mines/driver.mjs)
// next to the rebuild (games/cruel-mines/ports/web/index.html in the same Chromium), same recorded inputs, random
// numbers and solver layouts. One board of the case is shown (every step before it is replayed on both sides, not
// drawn), so every frame has the same size.
// Usage: node scripts/demo-cruel-mines.mjs [out.gif] [case] [board: 0 is the case's first "new" input]
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkDemoArgs } from "../lib/demo-args.mjs";
import { loadPlaywright } from "../lib/playwright.mjs";
import { serveDir } from "../lib/serve.mjs";
import { openOriginal } from "../games/cruel-mines/driver.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
checkDemoArgs(import.meta.url);
const out = path.resolve(process.argv[2] ?? "docs/assets/cruel-mines.gif");
const name = process.argv[3] ?? "greedy-guesses";
// cases are stored gzipped; read in memory, nothing is written to games/cruel-mines/cases
const casesDir = path.join(root, "games/cruel-mines/cases");
const file = path.join(casesDir, name + ".json");
if (!fs.existsSync(file) && !fs.existsSync(file + ".gz")) {
  const cases = [...new Set(fs.readdirSync(casesDir).filter((f) => /\.json(\.gz)?$/.test(f)).map((f) => f.replace(/\.json(\.gz)?$/, "")))].sort();
  console.error(`demo-cruel-mines: no case "${name}" in games/cruel-mines/cases (cases: ${cases.join(", ")})`);
  process.exit(2);
}
const c = JSON.parse((fs.existsSync(file + ".gz") ? zlib.gunzipSync(fs.readFileSync(file + ".gz")) : fs.readFileSync(file)).toString("utf8"));
const rawBoard = process.argv[4];
const BOARD = rawBoard === undefined ? 2 : rawBoard.trim() === "" ? NaN : Number(rawBoard);
// the board: from its "new" input up to the next one
const news = c.inputs.map((i, n) => (i.action?.type === "new" ? n : -1)).filter((n) => n >= 0);
if (news.length === 0) {
  console.error(`demo-cruel-mines: ${name} has no boards`);
  process.exit(2);
}
if (!Number.isInteger(BOARD) || BOARD < 0 || BOARD >= news.length) {
  console.error(`demo-cruel-mines: ${name} has boards 0 to ${news.length - 1}, got ${rawBoard ?? BOARD}`);
  process.exit(2);
}
const pw = loadPlaywright();
const first = news[BOARD];
const last = news[BOARD + 1] ?? c.inputs.length;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rea-cruel-mines-"));
let orig = null, browser = null, sPort = null;
try {
  orig = await openOriginal({ seed: c.seed });
  sPort = await serveDir(path.join(root, "games/cruel-mines/ports/web"));
  browser = await pw.chromium.launch();
  const right = await browser.newPage({ viewport: { width: 520, height: 720 }, deviceScaleFactor: 1 });
  await right.addInitScript((rec) => { window.__case = rec; }, { tape: c.tape, shapes: c.shapes });
  await right.goto(`${sPort.url}/`);
  await right.waitForFunction(() => window.__rea);

  const labels = [];
  let stepsSame = 0, k = 0;
  for (let n = 0; n < last; n++) {
    const inp = c.inputs[n];
    const fo = await orig.step(inp);
    const fp = await right.evaluate((i) => window.__rea.step(i), inp);
    if (same(fo, fp)) stepsSame++;
    if (n < first) continue;
    const f = String(k).padStart(4, "0");
    // the original's board element is as wide as its card: clip to the cells
    const clip = await orig.page.evaluate(() => {
      const a = game.cells[0][0].getBoundingClientRect(), b = game.cells[game.height - 1][game.width - 1].getBoundingClientRect();
      return { x: a.left + scrollX, y: a.top + scrollY, width: b.right - a.left, height: b.bottom - a.top };
    });
    await orig.page.screenshot({ path: path.join(tmp, `l${f}.png`), clip, fullPage: true });
    await right.locator("#board").screenshot({ path: path.join(tmp, `r${f}.png`) });
    const a = inp.action;
    const what = a.type === "new" ? `new ${a.w}x${a.h}, ${a.mines} mines` : a.x === undefined ? a.type : `${a.type} ${a.x},${a.y}`;
    labels.push({ i: k++, same: same(fo, fp), extra: `step ${n + 1}: ${what}  ·  ${fo.status}${fo.asked.length ? "  ·  asked: " + fo.asked.join(", ") : ""}` });
  }
  const tapeUsed = await right.evaluate(() => window.__rea.tapeUsed());
  fs.writeFileSync(path.join(tmp, "labels.json"), JSON.stringify(labels));
  console.log(`case ${name}: steps ${first + 1} to ${last}, ${labels.length} frames, every step's full state identical ${stepsSame}/${last}`);
  console.log(`tape: the port used ${tapeUsed} random numbers up to the end of the board`);
  const python = process.env.PYTHON ?? (process.platform === "win32" ? "py" : "python3");
  execFileSync(python, [path.join(root, "scripts/compose.py"), tmp, out, "Original (MIT)", "Rebuild, checked by rea-games", "step"], { stdio: "inherit", env: { ...process.env, FPS: process.env.FPS ?? "6", WIDTH: process.env.WIDTH ?? "860" } });
  console.log("wrote", out);
} finally {
  await Promise.allSettled([browser?.close(), sPort?.close(), orig?.close()]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
