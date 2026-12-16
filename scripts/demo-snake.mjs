// Renders the hero GIF for Snake: the ORIGINAL (originals/snake, driven by games/snake/driver.mjs) next to the
// rebuild (games/snake/ports/web/index.html in the same Chromium), same recorded inputs, window size and random numbers.
// Usage: node scripts/demo-snake.mjs [out.gif] [case] [every-Nth-step] [steps]
// compose.py needs Python with Pillow and ffmpeg; set PYTHON when Python is not `python3` (for example PYTHON=py).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkDemoArgs } from "../lib/demo-args.mjs";
import { loadPlaywright } from "../lib/playwright.mjs";
import { serveDir } from "../lib/serve.mjs";
import { openOriginal } from "../games/snake/driver.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
checkDemoArgs(import.meta.url);
const out = path.resolve(process.argv[2] ?? "docs/assets/snake.gif");
const name = process.argv[3] ?? "win-tiny";
const EVERY = Number(process.argv[4] ?? 6);
if (!Number.isInteger(EVERY) || EVERY < 1) {
  console.error(`demo-snake: every-Nth-step must be a whole number of 1 or more, got ${JSON.stringify(process.argv[4])}`);
  process.exit(2);
}
const requestedSteps = Number(process.argv[5] ?? 700);
if (!Number.isInteger(requestedSteps) || requestedSteps < 1) {
  console.error(`demo-snake: steps must be a whole number of 1 or more, got ${JSON.stringify(process.argv[5])}`);
  process.exit(2);
}
// cases are stored gzipped; read in memory, nothing is written to games/snake/cases
const casesDir = path.join(root, "games/snake/cases");
const file = path.join(casesDir, name + ".json");
if (!fs.existsSync(file) && !fs.existsSync(file + ".gz")) {
  const cases = [...new Set(fs.readdirSync(casesDir).filter((f) => /\.json(\.gz)?$/.test(f)).map((f) => f.replace(/\.json(\.gz)?$/, "")))].sort();
  console.error(`demo-snake: no case "${name}" in games/snake/cases (cases: ${cases.join(", ")})`);
  process.exit(2);
}
const pw = loadPlaywright();
const c = JSON.parse(fs.existsSync(file) ? fs.readFileSync(file, "utf8") : zlib.gunzipSync(fs.readFileSync(file + ".gz")).toString("utf8"));
const STEPS = Math.min(c.inputs.length, requestedSteps);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rea-snake-"));
let orig = null, sPort = null, browser = null;
try {
  orig = await openOriginal({ seed: c.seed, viewport: c.viewport, scale: 2 }); // drawn at twice the size, same game
  sPort = await serveDir(path.join(root, "games/snake/ports/web"));
  browser = await pw.chromium.launch();
  const right = await browser.newPage({ viewport: { width: 420, height: 720 }, deviceScaleFactor: 2 });
  await right.addInitScript(([tape, view]) => { window.__tape = tape; window.__view = view; }, [c.tape, c.viewport]);
  await right.goto(`${sPort.url}/`);
  await right.waitForFunction(() => window.__rea);
  await right.addStyleTag({ content: "nav.site,header,p.keys,.hud,#pad{display:none}main{width:200px}" });
  const portShot = right.locator("#court");

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const labels = [];
  let stepsSame = 0, shownSame = 0, windowOk = same(orig.initial, await right.evaluate(() => window.__rea.snapshot())), k = 0;
  for (let n = 0; n < STEPS; n++) {
    const inp = c.inputs[n];
    const fo = await orig.step(inp);
    const fp = await right.evaluate((i) => window.__rea.step(i), inp);
    if (same(fo, fp)) stepsSame++; else windowOk = false;
    if ((n + 1) % EVERY === 0 || n === STEPS - 1) {
      const f = String(k).padStart(4, "0");
      await orig.page.screenshot({ path: path.join(tmp, `l${f}.png`) });
      await portShot.screenshot({ path: path.join(tmp, `r${f}.png`) });
      labels.push({ i: k++, same: windowOk, extra: `step ${n + 1} of ${STEPS}  ·  length ${fo.length}  ·  compared: grid, body, food, speed, dialogs, focus, timers` });
      if (windowOk) shownSame++;
      windowOk = true;
    }
  }
  const tapeOrig = await orig.tape();
  const tapeUsed = await right.evaluate(() => window.__rea.tapeUsed());
  fs.writeFileSync(path.join(tmp, "labels.json"), JSON.stringify(labels));
  console.log(`case ${name}: ${STEPS} steps, ${labels.length} frames shown (every ${EVERY}th)`);
  console.log(`shown frames identical ${shownSame}/${labels.length}; every step's full state identical ${stepsSame}/${STEPS}`);
  console.log(`tape: original drew ${tapeOrig.length}, port used ${tapeUsed}, recording has ${c.tape.length}`);
  execFileSync(process.env.PYTHON ?? "python3", [path.join(root, "scripts/compose.py"), tmp, out, "Original Snake (MIT)", "Rebuild, checked by rea-games", "frame"], { stdio: "inherit", env: { ...process.env, PYTHONUTF8: "1", FPS: process.env.FPS ?? "12", WIDTH: process.env.WIDTH ?? "760" } });
  console.log("wrote", out);
} finally {
  await Promise.allSettled([browser?.close(), sPort?.close(), orig?.close()]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
