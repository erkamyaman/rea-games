// Records the ORIGINAL "rocks" page (originals/rocks, MIT) into replayable cases.
// The page runs unmodified in headless Chrome (driver.mjs). A case is the seeded random numbers it drew for play
// (tape), the inputs fed to it ({dt, keys} per step) and the state it was in (one object per step, the first being
// the state right after load). Inputs come from scripted pilots that look only at the previous step's state, the way
// a person looks at the screen, so they react to the game. The pilots keep their OWN copy of the field's size: if it
// were wrong they would only fly badly; every number in a trace comes from the original.
//   node games/rocks/record.mjs            record every case
//   node games/rocks/record.mjs --visual   replay the recorded inputs with other cosmetic-stream seeds and check
//                                          that tape and trace do not change
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../../lib/rng.mjs";
import { firstDiff } from "../../lib/compare.mjs";
import { openOriginal, T0 } from "./driver.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DT = 1000 / 60;
const DTS = [8, DT, 20, 33, 50, 100];
const FW = 780, FH = 540; // the field, as the pilots know it
export const KNOWN_ERROR = "Cannot read properties of null (reading 'leave')";

const pick = (r, a) => a[Math.floor(r() * a.length)];
const wrapd = (d, span) => ((((d + span / 2) % span) + span) % span) - span / 2;
const angle = (d) => ((((d + 180) % 360) + 360) % 360) - 180; // -180..180

// ---- a pilot turns the wanted set of held keys into key events, and starts games from the title screen
function pilot({ r, frames, dt = DT, dtMix = false, stall = 0, games = Infinity, wait = [20, 90],
  aim = 3, fireTol = 2, thrust = 0.02, dodge = 0.3, brake = 0.6, still = false, spin = 0, stray = 0, pause = 0, doublePause = 0, revive = 30 }) {
  const held = new Set();
  let prev = null, prevDelta = 0, clock = 0;
  let w = -1, started = 0, holdStart = 0, sloppy = 0, thrustFor = 0, spinDir = 1, strayKey = null, strayFor = 0, paused = false, frozen = 0;
  return (obs, i) => {
    if (i >= frames) return null;
    let d = dtMix ? pick(r, DTS) : dt;
    if (stall && r() < stall) d = 100 + Math.floor(r() * 300);
    const want = new Set();
    const extra = [];
    if (obs.fsm === "waiting") {
      if (holdStart > 0) { holdStart--; want.add("space"); }
      else if (started < games) {
        if (w < 0) w = wait[0] + Math.floor(r() * (wait[1] - wait[0] + 1));
        if (w-- === 0) { started++; holdStart = 1 + Math.floor(r() * 3); want.add("space"); w = -1; }
      }
    } else if (obs.ship.on && !still) {
      const s = obs.ship;
      if (spin && r() < spin) spinDir = -spinDir;
      // targets across the wrapped edges, with a speed guessed from where each was one step ago
      const targets = [];
      const speedOf = (x, y, list, size) => {
        if (!prev || prevDelta <= 0) return [0, 0];
        let b = null, bd = 6 + 4 * prevDelta;
        for (const q of list) {
          if (size !== undefined && q[3] !== size) continue;
          const d = Math.hypot(wrapd(x - q[0], FW), wrapd(y - q[1], FH));
          if (d < bd) { bd = d; b = q; }
        }
        return b ? [wrapd(x - b[0], FW) / prevDelta, wrapd(y - b[1], FH) / prevDelta] : [0, 0];
      };
      for (const k of obs.rocks) if (k[5]) targets.push({ x: k[0], y: k[1], v: speedOf(k[0], k[1], prev ? prev.rocks : [], k[3]), rad: 10 * k[3] });
      if (obs.alien.on && obs.alien.x > 0 && obs.alien.x < FW) targets.push({ x: obs.alien.x, y: obs.alien.y, v: [obs.alien.vx, obs.alien.vy], rad: 12, alien: true });
      let shoot = null, threat = null;
      for (const t of targets) {
        const dx = wrapd(t.x - s.x, FW), dy = wrapd(t.y - s.y, FH), [vx, vy] = t.v;
        // closest approach to the ship, in delta units
        const vv = vx * vx + vy * vy, tc = vv ? Math.max(0, -(dx * vx + dy * vy) / vv) : 0;
        const miss = Math.hypot(dx + vx * tc, dy + vy * tc);
        if (miss < t.rad + 14 && tc < 40 && (!threat || tc < threat.tc)) threat = { ...t, tc, miss };
        // where a shot (6 px per delta) meets it
        const a = vv - 36, b = 2 * (dx * vx + dy * vy), c = dx * dx + dy * dy, disc = b * b - 4 * a * c;
        let ti = Math.sqrt(c) / 6;
        if (Math.abs(a) > 1e-9 && disc >= 0) { const r1 = (-b - Math.sqrt(disc)) / (2 * a), r2 = (-b + Math.sqrt(disc)) / (2 * a); ti = Math.min(...[r1, r2].filter((z) => z > 0), ti); }
        t.aimX = dx + vx * ti; t.aimY = dy + vy * ti; t.ti = ti; t.dist = Math.sqrt(c);
        const rank = (t.alien ? 0.5 : 1) * t.dist;
        if (!shoot || rank < shoot.rank) shoot = { ...t, rank };
      }
      const target = threat && threat.tc < 25 ? threat : shoot;
      if (r() < 0.02) sloppy = (r() * 2 - 1) * aim * 3;
      if (spin) {
        want.add(spinDir > 0 ? "right" : "left");
        if (r() < 0.8) want.add("space");
      } else if (brake && Math.hypot(s.vx, s.vy) > brake && (!threat || threat.tc > 20) && thrustFor === 0) {
        // nothing coming: turn against the motion and thrust to slow down (there is no drag below speed 8)
        const wantRot = (Math.atan2(-s.vy, -s.vx) * 180) / Math.PI + 90;
        const diff = angle(wantRot - s.rot);
        if (diff < -4) want.add("left"); else if (diff > 4) want.add("right");
        if (Math.abs(diff) < 20) want.add("up");
      } else if (target) {
        const wantRot = (Math.atan2(target.aimY, target.aimX) * 180) / Math.PI + 90;
        const diff = angle(wantRot - s.rot + sloppy);
        if (diff < -aim) want.add("left"); else if (diff > aim) want.add("right");
        const cone = Math.max(fireTol, (Math.atan2(target.rad * 0.7, Math.hypot(target.aimX, target.aimY)) * 180) / Math.PI);
        if (Math.abs(diff) < cone && target.ti < 48 && r() < 0.95) want.add("space");
        if (threat && threat.tc < 10 && threat.miss < threat.rad && r() < dodge) thrustFor = 2 + Math.floor(r() * 5);
      }
      if (thrustFor > 0) { thrustFor--; want.add("up"); } else if (r() < thrust * 0.1) thrustFor = 5 + Math.floor(r() * 30);
    }
    prevDelta = (Math.floor(clock + d) - Math.floor(clock)) / 30; clock += d; prev = obs;
    // stray keys that change nothing in play (frame counter, grid, sound, unused codes), and pausing
    if (strayFor > 0) { strayFor--; want.add(strayKey); }
    else if (stray && r() < stray) { strayKey = pick(r, ["f", "g", "m", "h", "down"]); strayFor = 1 + Math.floor(r() * 4); want.add(strayKey); }
    if (pause && r() < pause) { extra.push("+p", "-p"); paused = !paused; }
    // a frame loop stopped by an error (see GAME.md): pausing and resuming starts a new one
    if (revive && obs.loops === 0 && !paused) { if (++frozen > revive) { extra.push("+p", "-p", "+p", "-p"); frozen = 0; } } else frozen = 0;
    if (doublePause && r() < doublePause) extra.push("+p", "-p", "+p", "-p");
    const keys = [];
    for (const k of held) if (!want.has(k)) { keys.push("-" + k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { keys.push("+" + k); held.add(k); }
    return { dt: d, keys: keys.concat(extra) };
  };
}

// ---- coverage read off a recorded trace (independent of any port)
export function analyze(trace, inputs) {
  const c = {
    steps: inputs.length, games: 0, gameOvers: 0, deaths: 0, levels: 0, maxLevel: 0, rocksHit: { 6: 0, 2: 0, small: 0 },
    saucers: 0, saucerDown: 0, saucerShots: 0, maxShots: 0, wraps: 0, maxSpeed: 0, pauses: 0, resumes: 0, doubleLoops: 0, errors: 0,
    maxRocks: 0, score: 0,
  };
  for (let f = 1; f < trace.length; f++) {
    const p = trace[f - 1], s = trace[f];
    if (p.fsm === "waiting" && s.fsm !== "waiting") c.games++;
    if (p.fsm !== "end_game" && s.fsm === "end_game") c.gameOvers++;
    if (p.ship.on && !s.ship.on && s.fsm !== "start") c.deaths++;
    if (p.fsm === "new_level" && s.fsm === "run") c.levels++;
    if (c.games) c.maxLevel = Math.max(c.maxLevel, s.level);
    // rocks broken, by size: a rock that is gone was hit; its three pieces are the next size down
    const sizes = (t) => t.rocks.reduce((m, k) => { m[k[3] === 6 ? 0 : k[3] === 2 ? 1 : 2]++; return m; }, [0, 0, 0]);
    // not across a new game's reset (it replaces every rock): the step that runs `start`, or one where a game began and
    // both frame loops ran it
    const reset = p.fsm === "start" || (p.fsm === "waiting" && s.fsm !== "waiting" && s.fsm !== "start");
    if (!reset && p.level === s.level) {
      const a = sizes(p), b = sizes(s);
      const big = Math.max(0, a[0] - b[0]), mid = Math.max(0, a[1] + 3 * big - b[1]), small = Math.max(0, a[2] + 3 * mid - b[2]);
      c.rocksHit[6] += big; c.rocksHit[2] += mid; c.rocksHit.small += small;
    }
    if (!p.alien.on && s.alien.on) c.saucers++;
    // hit (not gone off the side: it was well inside the field) and 200 points for it
    if (p.alien.on && !s.alien.on && p.alien.x > 40 && p.alien.x < FW - 40 && s.score - p.score >= 200) c.saucerDown++;
    c.saucerShots += s.alienShots.filter((x, i) => x && !p.alienShots[i]).length;
    c.maxShots = Math.max(c.maxShots, s.shots.filter(Boolean).length);
    if (p.ship.on && s.ship.on && (Math.abs(s.ship.x - p.ship.x) > FW / 2 || Math.abs(s.ship.y - p.ship.y) > FH / 2)) c.wraps++;
    if (s.ship.on) c.maxSpeed = Math.max(c.maxSpeed, Math.hypot(s.ship.vx, s.ship.vy));
    if (p.loops > 0 && s.loops === 0) c.pauses++;
    if (s.loops > 1 && p.loops <= 1) c.doubleLoops++;
    if (p.loops === 0 && s.loops > 0) c.resumes++;
    c.errors = s.errors;
    c.maxRocks = Math.max(c.maxRocks, s.rocks.length);
    c.score = Math.max(c.score, s.score);
  }
  return c;
}

export async function runCase({ seed, player, visualSeed }) {
  const g = await openOriginal({ seed, visualSeed });
  try {
    const trace = [g.initial];
    const inputs = [];
    for (let i = 0; ; i++) {
      const inp = player(trace[trace.length - 1], i);
      if (!inp) break;
      const st = await g.step(inp);
      inputs.push(inp);
      trace.push(st);
    }
    // the only error the original is known to throw is the ship hit twice in one look (GAME.md, "Quirks"); anything
    // else could come from the driver's own fakes, so it is not recorded as the game's behavior
    const errors = await g.errors();
    const other = errors.filter((m) => m !== KNOWN_ERROR);
    if (other.length) throw new Error("the original threw something other than the known ship crash: " + other.join(" | "));
    return { tape: await g.tape(), inputs, trace, callers: await g.callers() };
  } finally { await g.close(); }
}

// the same inputs fed again, for the cosmetic-stream check
const replay = (inputs) => (obs, i) => inputs[i] ?? null;

export function buildCases() {
  const R = (s) => mulberry32(s * 7919 + 17);
  const cases = [];
  const add = (name, seed, make) => cases.push({ name, seed, make: () => make(R(seed)) });
  // the title screen: rocks drift, nothing else
  add("idle-title", 1, (r) => pilot({ r, frames: 600, games: 0 }));
  // a ship that never moves: hit by rocks, waits for a clear centre, game over, the title again, a second game
  add("sit-still", 2, (r) => pilot({ r, frames: 3000, dt: 33, still: true, games: 2 }));
  // a pilot that aims and shoots, at 60 Hz, 30 Hz, mixed frame times, long frames, short frames, stalls
  add("pilot-60fps", 3, (r) => pilot({ r, frames: 6000 }));
  add("pilot-mixed-dt", 5, (r) => pilot({ r, frames: 4000, dtMix: true }));
  add("pilot-100ms", 6, (r) => pilot({ r, frames: 2500, dt: 100 }));
  add("pilot-8ms", 7, (r) => pilot({ r, frames: 3000, dt: 8 }));
  add("pilot-stalls", 8, (r) => pilot({ r, frames: 4000, stall: 0.03 }));
  // flying a lot: the speed limit and every edge and corner of the field
  add("thruster", 9, (r) => pilot({ r, frames: 3000, thrust: 3, dodge: 1, aim: 10 }));
  // turning and firing all the time: every shot in the air at once
  add("spinner", 10, (r) => pilot({ r, frames: 3000, spin: 0.01 }));
  // a poor shot that dies often and plays several games
  add("sloppy", 11, (r) => pilot({ r, frames: 4000, dt: 33, aim: 25, fireTol: 15, thrust: 1, dodge: 0, games: 6 }));
  // pause and resume, twice in one step (two frame loops from then on), and keys that do nothing in play
  add("pause-and-keys", 12, (r) => pilot({ r, frames: 4000, pause: 0.004, doublePause: 0.0015, stray: 0.02 }));
  // a long careful game at 30 Hz, to meet the saucer many times
  add("saucer-hunt", 13, (r) => pilot({ r, frames: 7000, dt: 33, dodge: 0.9 }));
  return cases;
}

export async function record({ only, log = () => {} } = {}) {
  const outDir = path.join(here, "cases");
  fs.mkdirSync(outDir, { recursive: true });
  const cases = buildCases().filter((c) => !only || only.includes(c.name));
  let frames = 0, inputs = 0;
  const callers = {};
  for (const c of cases) {
    const res = await runCase({ seed: c.seed, player: c.make() });
    const { tape, inputs: inp, trace } = res;
    for (const [k, v] of Object.entries(res.callers)) callers[k] = (callers[k] || 0) + v;
    // written beside the case first, then renamed over it: an interrupted run never leaves a half-written case. The
    // packed copy of this case is stale once the new one is in (verify would read both), so it goes only after the
    // rename; other cases keep theirs.
    const file = path.join(outDir, `${c.name}.json`);
    fs.writeFileSync(file + ".part", JSON.stringify({ game: "rocks", name: c.name, seed: c.seed, clock0: T0, tape, inputs: inp, trace }));
    fs.renameSync(file + ".part", file);
    fs.rmSync(file + ".gz", { force: true });
    const a = analyze(trace, inp);
    frames += trace.length; inputs += inp.length;
    log(`${c.name.padEnd(16)} steps ${String(inp.length).padStart(5)} randoms ${String(tape.length).padStart(5)} ${JSON.stringify(a)}`);
  }
  log("Math.random callers: " + JSON.stringify(callers));
  return { cases: cases.length, inputs, frames };
}

// Same inputs, other cosmetic-stream seeds: the tape and the trace must not change.
export async function checkVisual(log = console.log) {
  const dir = path.join(here, "cases");
  let bad = 0, checked = 0;
  for (const f of fs.readdirSync(dir).filter((n) => /\.json(\.gz)?$/.test(n)).sort()) {
    const buf = fs.readFileSync(path.join(dir, f));
    const c = JSON.parse((f.endsWith(".gz") ? zlib.gunzipSync(buf) : buf).toString("utf8"));
    for (const vs of [12345, 987654321]) {
      const res = await runCase({ seed: c.seed, visualSeed: vs, player: replay(c.inputs) });
      const d = firstDiff({ tape: c.tape, trace: c.trace }, { tape: res.tape, trace: res.trace });
      checked++;
      if (d) { bad++; log(`  DIFF ${c.name} visualSeed ${vs}: ${d}`); } else log(`  same: ${c.name} with visual seed ${vs}`);
    }
  }
  log(bad ? `${bad} of ${checked} replays changed with the cosmetic seed` : `all ${checked} replays identical with other cosmetic seeds`);
  return { checked, bad };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--visual")) process.exitCode = (await checkVisual()).bad ? 1 : 0;
  else {
    const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
    console.log(JSON.stringify(await record({ only: only.length ? only : undefined, log: console.log })));
  }
}
