// Renders the hero GIF for Cruel Mines: the ORIGINAL (originals/cruel-mines, driven by games/cruel-mines/driver.mjs)
// next to the rebuild (games/cruel-mines/ports/web/index.html in the same Chromium), same recorded inputs, random
// numbers and solver layouts. One board of the case is shown (every step before it is replayed on both sides, not
// drawn), so every frame has the same size.
// Usage: node scripts/demo-cruel-mines.mjs [out.gif] [case] [board: 0 is the case's first "new" input]
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import os from "node:os";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadPlaywright } from "../lib/playwright.mjs";
import { openOriginal } from "../games/cruel-mines/driver.mjs";

const pw = loadPlaywright();
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(process.argv[2] ?? "docs/assets/cruel-mines.gif");
const name = process.argv[3] ?? "greedy-guesses";
// cases are stored gzipped; read in memory, nothing is written to games/cruel-mines/cases
const file = path.join(root, "games/cruel-mines/cases", name + ".json");
const c = JSON.parse((fs.existsSync(file + ".gz") ? zlib.gunzipSync(fs.readFileSync(file + ".gz")) : fs.readFileSync(file)).toString("utf8"));
const BOARD = Number(process.argv[4] ?? 2);
// the board: from its "new" input up to the next one
const news = c.inputs.map((i, n) => (i.action?.type === "new" ? n : -1)).filter((n) => n >= 0);
const first = news[BOARD];
const last = news[BOARD + 1] ?? c.inputs.length;

// serves the port's folder only, on this machine only: a path that does not decode is a 400, one outside the folder a 404
const serve = (dir) => new Promise((res) => {
  const s = http.createServer((q, r) => {
    let f;
    try { f = path.resolve(dir, q.url === "/" ? "index.html" : "." + decodeURIComponent(q.url.split("?")[0])); }
    catch { r.statusCode = 400; r.end(); return; }
    if (!f.startsWith(dir + path.sep)) { r.statusCode = 404; r.end(); return; }
    try { r.setHeader("content-type", f.endsWith(".html") ? "text/html" : "text/javascript"); r.end(fs.readFileSync(f)); } catch { r.statusCode = 404; r.end(); }
  }).listen(0, "127.0.0.1", () => res(s));
});

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rea-cruel-mines-"));
let orig = null, browser = null, sPort = null;
try {
  orig = await openOriginal({ seed: c.seed });
  sPort = await serve(path.join(root, "games/cruel-mines/ports/web"));
  browser = await pw.chromium.launch();
  const right = await browser.newPage({ viewport: { width: 520, height: 720 }, deviceScaleFactor: 1 });
  await right.addInitScript((rec) => { window.__case = rec; }, { tape: c.tape, shapes: c.shapes });
  await right.goto(`http://127.0.0.1:${sPort.address().port}/`);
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
  const python = process.platform === "win32" ? "py" : "python3";
  execFileSync(python, [path.join(root, "scripts/compose.py"), tmp, out, "Original (MIT)", "Rebuild, checked by rea-games", "step"], { stdio: "inherit", env: { ...process.env, FPS: process.env.FPS ?? "6", WIDTH: process.env.WIDTH ?? "860" } });
  console.log("wrote", out);
} finally {
  await browser?.close();
  sPort?.close();
  await orig?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
