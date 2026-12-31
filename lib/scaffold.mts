// `rea-games new <game>`: the files every game needs, with the contract spelled out.
import fs from "node:fs";
import path from "node:path";

export const GAME_NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
export const PLACEHOLDER_REPO = "OWNER/REPO";
export const PLACEHOLDER_LICENSE = "SPDX-ID";

export function isValidGameName(name: unknown) {
  return typeof name === "string" && GAME_NAME_RE.test(name) && name !== "all";
}

// A name that passes, made from one that does not: lowercase, every run of other characters one dash, no dash at
// either end. Null when nothing usable is left or the result would be the reserved "all".
export function suggestGameName(name: unknown) {
  if (typeof name !== "string") return null;
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return isValidGameName(s) ? s : null;
}

export function scaffold(root: string, name: unknown) {
  if (typeof name !== "string" || !GAME_NAME_RE.test(name)) {
    const suggestion = suggestGameName(name);
    throw new Error(`${JSON.stringify(name)} is not a game name: use lowercase letters, digits and dashes${suggestion ? `, such as ${suggestion}` : ""}`);
  }
  if (name === "all") throw new Error('"all" is reserved: verify and pack read it as every game, so a game of that name could not be reached');
  const dir = path.join(root, "games", name);
  if (fs.existsSync(dir)) throw new Error(`games/${name} already exists`);
  fs.mkdirSync(path.join(dir, "cases"), { recursive: true });
  fs.mkdirSync(path.join(dir, "ports/web"), { recursive: true });
  fs.copyFileSync(new URL("../docs/assets/logo.png", import.meta.url), path.join(dir, "ports/web/favicon.png"));
  const w = (f: string, s: string) => fs.writeFileSync(path.join(dir, f), s);
  w("game.json", JSON.stringify({
    name, title: name,
    original: { repo: PLACEHOLDER_REPO, license: PLACEHOLDER_LICENSE, path: `originals/${name}` },
    record: "record.mjs",
    ports: { web: { cmd: ["node", "ports/web/run.mjs"], play: "ports/web/index.html" } },
  }, null, 2) + "\n");
  w("record.mjs", `// Records the ORIGINAL (originals/${name}) into cases/*.json. Run it unmodified; wrap the browser, not the game.
// A case is { game, name, tape, inputs, trace }:
//   tape   every random number the original used, in order (the port reads them back)
//   inputs what the player (and the clock) did, one entry per step
//   trace  the state after each step, plus the initial state first; read it from the live game
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stageCases } from "../../lib/stage.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

export async function record({ dir = here } = {}) {
  return stageCases(path.join(dir, "cases"), async (write) => {
    // TODO: open the original, replace the clock / requestAnimationFrame / Math.random, play seeded input scripts,
    // and write each case with write(\`\${name}.json\`, JSON.stringify(c)).
    throw new Error("record.mjs is a stub: write the recorder for ${name}");
  });
}
`);
  w("GAME.md", `# ${name}: behavior spec

Original: OWNER/REPO (licence), vendored unmodified in \`originals/${name}\`.

## What was recorded
(how the original was driven, what a trace entry holds, how many cases and inputs there are)

## State that is compared
(every field verify compares, in order, with its units)

## Constants
(every number the port needs, with units and where it came from in the recording)

## Randomness (the tape order)
(how random numbers are seeded, saved as the tape, and the order they are drawn in; omit this section when the game draws no random numbers)

## Order of operations in one step
(the rules, as the ordered steps inside one step, with the formulas)

## Quirks
(things the original does that look like bugs; the port must match them)

## Not modelled, and why that is safe
(what is not modelled, and why it cannot change the trace)

## Coverage
(what the cases cover, read off the traces)

## Not covered
(what the recordings do not cover)
`);
  w("ports/web/run.mjs", `// Runner protocol: a case without its recorded trace on stdin, { trace, tapeUsed } on stdout.
const c = JSON.parse(Buffer.concat(await Array.fromAsync(process.stdin)).toString("utf8"));
let used = 0;
const rng = () => { if (used >= c.tape.length) throw new Error("asked for more random numbers than the original used"); return c.tape[used++]; };
const trace = []; // TODO: step your port through c.inputs and push one state per step
process.stdout.write(JSON.stringify({ trace, tapeUsed: used }));
`);
  w("ports/web/index.html", `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${name} · rea-games</title>
<meta name="description" content="TODO: one sentence on how ${name} is played.">
<meta property="og:title" content="${name} · rea-games">
<meta property="og:description" content="TODO: one sentence on how ${name} is played.">
<meta property="og:image" content="https://erkamyaman.github.io/rea-games/assets/social-preview.png">
<link rel="icon" href="./favicon.png">
<style>
  :root { --bg:#141821; --panel:#1d2432; --border:#2e3a50; --text:#eef2fa; --muted:#9aa5bc; --accent:#4f8cff; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100dvh; display:grid; place-items:center; background:radial-gradient(circle at 50% 18%,#1f293c 0%,var(--bg) 72%); color:var(--text);
         font:16px/1.4 system-ui,-apple-system,sans-serif; text-align:center; }
  main { width:min(100%, 460px); padding:16px; display:flex; flex-direction:column; gap:12px; }
  p { margin:0 auto; color:var(--muted); max-width:44ch; font-size:14px; }
  nav.site { display:flex; justify-content:space-between; align-items:baseline; gap:12px; font-size:14px; }
  nav.site a { color:var(--muted); text-decoration:none; padding:4px 0; border-radius:4px; }
  nav.site a:hover { color:var(--text); text-decoration:underline; }
  nav.site a:focus-visible { outline:2px solid var(--accent); outline-offset:3px; color:var(--text); }
  button:focus-visible { outline:2px solid var(--accent); outline-offset:3px; }
  nav.site a.repo { font-size:13px; }
  .hud { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; background:var(--panel); border:1px solid var(--border); border-radius:14px; }
  .hud h1 { margin:0; font-size:18px; letter-spacing:0.2px; }
  .hud-btn { border:1px solid var(--border); background:#252f42; color:var(--text); border-radius:10px; padding:6px 10px; font:600 13px/1 system-ui,sans-serif; cursor:pointer; }
  .stage-wrap { position:relative; width:100%; aspect-ratio:4 / 5; background:#0f141d; border:1px solid var(--border); border-radius:16px; overflow:hidden; }
  canvas { width:100%; height:100%; display:block; touch-action:none; }
</style>
</head>
<body>
<main>
<nav class="site" aria-label="rea-games"><a href="../index.html">&larr; All games</a><a class="repo" href="https://github.com/erkamyaman/rea-games">rea-games on GitHub</a></nav>
<header class="hud">
  <h1>${name}</h1>
  <button type="button" class="hud-btn" id="btn-mute" aria-pressed="false">Sound: On</button>
</header>
<div class="stage-wrap"><canvas id="stage" aria-label="${name} game canvas"></canvas></div>
<p>TODO: wire the pure rules module into this DPR-scaled 60fps canvas loop so play and verify share the same logic.</p>
</main>
<script type="module">
// Minimal zero-dependency WebAudio SFX helper (unlocks on first user gesture).
const sfx = (() => {
  let ctx = null, muted = false;
  const ensure = () => (ctx ??= new (window.AudioContext || window.webkitAudioContext)());
  return {
    get muted() { return muted; },
    toggle() { muted = !muted; return muted; },
    tone(freq = 440, dur = 0.08, gain = 0.12) {
      if (muted) return;
      const ac = ensure();
      if (ac.state === "suspended") ac.resume();
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "triangle"; o.frequency.value = freq;
      g.gain.setValueAtTime(gain, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
    },
  };
})();

const muteBtn = document.getElementById("btn-mute");
muteBtn.addEventListener("click", () => {
  const m = sfx.toggle();
  muteBtn.textContent = m ? "Sound: Off" : "Sound: On";
  muteBtn.setAttribute("aria-pressed", String(m));
  if (!m) sfx.tone(520, 0.06, 0.08);
});

const cv = document.getElementById("stage");
const ctx = cv.getContext("2d");
let W = 0, H = 0, dpr = 1;
function resize() {
  const r = cv.parentElement.getBoundingClientRect();
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = r.width; H = r.height;
  cv.width = Math.max(1, Math.round(W * dpr));
  cv.height = Math.max(1, Math.round(H * dpr));
}
if (typeof ResizeObserver !== "undefined") new ResizeObserver(resize).observe(cv.parentElement);
window.addEventListener("resize", resize);
resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);
  // TODO: step rules(dt) and draw state here
  ctx.restore();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
</script>
</body>
</html>
`);
  return dir;
}
