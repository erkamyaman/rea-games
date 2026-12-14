import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyGames, summaryLines, crashReason, loadGame } from "../lib/verify.mjs";

// Ports are Node children that inherit this process's colour settings; a coloured stack is not what these tests are about.
delete process.env.FORCE_COLOR;
process.env.NO_COLOR = "1";

// The trace of the case made by makeRoot(). A port must never receive it from
// verify; a test port that needs to answer with it embeds it in its own source.
const RECORDED_TRACE = [{ s: 0 }, { s: 1 }];

// A port that answers every case with the trace it was built to play.
const ECHO_PORT = `let s = "";
process.stdin.on("data", (d) => (s += d));
process.stdin.on("end", () => {
  const c = JSON.parse(s);
  process.stdout.write(JSON.stringify({ trace: ${JSON.stringify(RECORDED_TRACE)}, tapeUsed: c.tape.length }));
});
`;

// games/<name> with one case and the given ports; every port runs ECHO_PORT unless it says otherwise.
function makeRoot(games) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-verify-"));
  for (const [name, ports] of Object.entries(games)) {
    const dir = path.join(root, "games", name);
    fs.mkdirSync(path.join(dir, "cases"), { recursive: true });
    fs.writeFileSync(path.join(dir, "port.mjs"), ECHO_PORT);
    fs.writeFileSync(path.join(dir, "cases", "one.json"), JSON.stringify({ inputs: [0, 1], tape: [0.5], trace: [{ s: 0 }, { s: 1 }] }));
    const meta = { name, original: { repo: "test/test", license: "MIT" }, ports: {} };
    for (const [port, extra] of Object.entries(ports)) meta.ports[port] = { cmd: ["node", "port.mjs"], ...extra };
    fs.writeFileSync(path.join(dir, "game.json"), JSON.stringify(meta));
  }
  return root;
}

const quiet = () => {};
const BROKEN_BUILD = { build: ["node", "-e", "process.exit(1)"] };

test("loadGame names the game.json it cannot parse", () => {
  const root = makeRoot({ a: { web: {} } });
  try {
    fs.writeFileSync(path.join(root, "games", "a", "game.json"), '{"name":');
    assert.throws(() => loadGame(root, "a"), (e) =>
      e.message.startsWith("games/a/game.json is not valid JSON:") &&
      e.message.includes("Unexpected end of JSON input"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a failing build is that port's failure, and the other ports and games still run", () => {
  const root = makeRoot({ a: { web: {}, broken: BROKEN_BUILD, last: {} }, b: { web: {} } });
  try {
    const results = verifyGames(root, ["a", "b"], null, quiet);
    assert.deepEqual(results.map((r) => `${r.name}/${r.port}`), ["a/web", "a/broken", "a/last", "b/web"]);
    const broken = results.find((r) => r.port === "broken");
    assert.equal(broken.error, "build of a/broken failed: node exited 1");
    for (const r of results.filter((r) => r !== broken)) assert.deepEqual([r.error, r.passed, r.cases], [undefined, 1, 1]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a build killed by a signal names the signal (issue #362)", { skip: process.platform === "win32" && "Windows has no POSIX signals" }, () => {
  const killed = { build: ["node", "-e", "process.kill(process.pid, 'SIGKILL')"] };
  const root = makeRoot({ a: { killed } });
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.equal(r.error, "build of a/killed failed: node was killed by SIGKILL");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a broken game.json is summarized and the next game still runs", () => {
  const root = makeRoot({ a: { web: {} }, b: { web: {} } });
  try {
    fs.writeFileSync(path.join(root, "games", "a", "game.json"), '{"name":');
    const results = verifyGames(root, ["a", "b"], "web", quiet);
    assert.equal(results.length, 2);
    assert.match(results[0].error, /^games\/a\/game\.json is not valid JSON:/);
    assert.equal(results[1].passed, 1);
    const [failed, passed] = summaryLines(results);
    assert.match(failed, /^a +=> FAIL games\/a\/game\.json is not valid JSON:/);
    assert.match(passed, /^b \/ web +=> 1\/1 cases identical/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a game.json with an empty ports object fails with a named message and the next game still runs", () => {
  const root = makeRoot({ a: { web: {} }, b: { web: {} } });
  try {
    fs.writeFileSync(path.join(root, "games", "a", "game.json"), '{"name":"a","ports":{}}');
    const results = verifyGames(root, ["a", "b"], null, quiet);
    assert.equal(results.length, 2);
    assert.equal(results[0].error, 'games/a/game.json has no ports; add one such as "web": { "cmd": ["node", "ports/web/run.mjs"] }');
    assert.equal(results[1].passed, 1);
    const [failed, passed] = summaryLines(results);
    assert.match(failed, /^a +=> FAIL games\/a\/game\.json has no ports; add one such as "web": \{ "cmd": \["node", "ports\/web\/run\.mjs"\] \}$/);
    assert.match(passed, /^b \/ web +=> 1\/1 cases identical/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("verify all --port skips a game with an empty ports object as before", () => {
  const root = makeRoot({ a: { web: {} }, b: { web: {} } });
  try {
    fs.writeFileSync(path.join(root, "games", "a", "game.json"), '{"name":"a","ports":{}}');
    const results = verifyGames(root, ["a", "b"], "web", quiet, { skipMissing: true });
    assert.equal(results.length, 2);
    assert.equal(results[0].skipped, true);
    assert.equal(results[1].passed, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a game.json without a ports object is summarized and the next game still runs", () => {
  for (const content of ['{"name":"a"}', '{"name":"a","ports":null}', '{"name":"a","ports":[]}', "null"]) {
    const root = makeRoot({ a: { web: {} }, b: { web: {} } });
    try {
      fs.writeFileSync(path.join(root, "games", "a", "game.json"), content);
      const results = verifyGames(root, ["a", "b"], "web", quiet);
      assert.equal(results.length, 2);
      assert.equal(results[0].error, 'games/a/game.json has no "ports" object');
      assert.equal(results[1].passed, 1);
      const [failed, passed] = summaryLines(results);
      assert.match(failed, /^a +=> FAIL games\/a\/game\.json has no "ports" object$/);
      assert.match(passed, /^b \/ web +=> 1\/1 cases identical/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test("a missing build command names the command and for cargo and dotnet says what to install", () => {
  const missingCargo = { build: ["cargo", "build"] };
  const missingDotnet = { build: ["dotnet", "build"] };
  const missingGeneric = { build: ["rea-games-no-such-builder"] };
  const root = makeRoot({ a: { bevy: missingCargo, unity: missingDotnet, other: missingGeneric } });
  const savedPath = process.env.PATH;
  process.env.PATH = ""; // ensure cargo and dotnet cannot be found even on machines that have them
  try {
    const results = verifyGames(root, ["a"], null, quiet);
    const bevy = results.find((r) => r.port === "bevy");
    assert.equal(bevy.error, "build of a/bevy failed: cargo not found (install Rust from https://rustup.rs)");
    const unity = results.find((r) => r.port === "unity");
    assert.equal(unity.error, "build of a/unity failed: dotnet not found (install the .NET 10 SDK from https://dot.net)");
    const other = results.find((r) => r.port === "other");
    assert.equal(other.error, "build of a/other failed: rea-games-no-such-builder not found");
  } finally {
    process.env.PATH = savedPath;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an unrunnable build command (EACCES) names the command and says it cannot be run", () => {
  const root = makeRoot({ a: { dir: { build: [os.tmpdir()] } } });
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.equal(r.error, `build of a/dir failed: ${os.tmpdir()} cannot be run (not an executable file)`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an unknown port is reported for that game, not thrown", () => {
  const root = makeRoot({ a: { web: {} }, b: { web: {} } });
  try {
    const [single] = verifyGames(root, ["a"], "nope", quiet);
    assert.match(single.error, /has no port "nope" \(has: web\)/);
    const all = verifyGames(root, ["a", "b"], "nope", quiet);
    assert.equal(all.length, 2);
    assert.ok(all.every((r) => r.skipped && !r.error));
    const singleAll = verifyGames(root, ["a"], "nope", quiet, { skipMissing: true });
    assert.equal(singleAll.length, 1);
    assert.ok(singleAll[0].skipped && !singleAll[0].error);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an unknown port on a game with no ports prints (has: none)", () => {
  const root = makeRoot({ a: {} });
  try {
    const [single] = verifyGames(root, ["a"], "web", quiet);
    assert.match(single.error, /has no port "web" \(has: none\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("when verifying multiple games for one port, games without that port are skipped", () => {
  const root = makeRoot({ a: { web: {}, bevy: {} }, b: { web: {} } });
  try {
    const results = verifyGames(root, ["a", "b"], "bevy", quiet);
    assert.equal(results.length, 2);
    assert.deepEqual([results[0].passed, results[0].skipped], [1, undefined]);
    assert.deepEqual([results[1].skipped, results[1].error], [true, undefined]);
    assert.deepEqual(summaryLines(results), [
      "a / bevy  => 1/1 cases identical, 2 inputs, 2 recorded states",
      "b / bevy  => skipped, no bevy port",
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("when verifying multiple games for one port, a null port entry fails instead of being skipped (issue #361)", () => {
  const root = makeRoot({ a: { web: {} }, b: { web: {} } });
  const gameJson = path.join(root, "games", "b", "game.json");
  const meta = JSON.parse(fs.readFileSync(gameJson, "utf8"));
  meta.ports.web = null;
  fs.writeFileSync(gameJson, JSON.stringify(meta));
  try {
    const results = verifyGames(root, ["a", "b"], "web", quiet);
    assert.equal(results.length, 2);
    assert.deepEqual([results[0].passed, results[0].skipped], [1, undefined]);
    assert.equal(results[1].skipped, undefined);
    assert.match(results[1].error, /^the web port in games\/b\/game\.json is null/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the log names the failure as it happens and ends with one line per port", () => {
  const wrong = { cmd: ["node", "-e", "process.stdout.write(JSON.stringify({ trace: [], tapeUsed: 0 }))"] };
  const root = makeRoot({ a: { web: {}, broken: BROKEN_BUILD, wrong } });
  try {
    const lines = [];
    const results = verifyGames(root, ["a"], null, (l) => lines.push(l));
    assert.ok(lines.includes("  FAIL build of a/broken failed: node exited 1"), lines.join("\n"));
    assert.deepEqual(summaryLines(results), [
      "a / web     => 1/1 cases identical, 2 inputs, 2 recorded states",
      "a / broken  => FAIL build of a/broken failed: node exited 1",
      "a / wrong   => FAIL 0/1 cases identical, 0 inputs, 0 recorded states",
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a crashed Node port is reported with its error and where it was thrown", () => {
  const crash = { cmd: ["node", "-e", "throw new Error('boom')"] };
  const root = makeRoot({ a: { crash } });
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0].problem, /^port exited 1: Error: boom \| at \[eval\]:1:\d+$/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("invalid port output is named clearly and does not stop the next game", () => {
  const root = makeRoot({
    null: { web: { cmd: ["node", "-e", 'process.stdout.write("null")'] } },
    notrace: { web: { cmd: ["node", "-e", 'process.stdout.write("{}")'] } },
    trace: { web: { cmd: ["node", "-e", 'process.stdout.write(JSON.stringify({ trace: [] }))'] } },
    array: { web: { cmd: ["node", "-e", 'process.stdout.write(JSON.stringify({ trace: {}, tapeUsed: 1 }))'] } },
    neg: { web: { cmd: ["node", "-e", 'process.stdout.write(JSON.stringify({ trace: [], tapeUsed: -1 }))'] } },
    frac: { web: { cmd: ["node", "-e", 'process.stdout.write(JSON.stringify({ trace: [], tapeUsed: 1.5 }))'] } },
    good: { web: {} },
  });
  try {
    const results = verifyGames(root, ["null", "notrace", "trace", "array", "neg", "frac", "good"], null, quiet);
    assert.deepEqual(results.map((r) => r.failures[0]?.problem), [
      'port output is not an object with "trace" and "tapeUsed"',
      'port output has no "trace" array',
      'port output has no "tapeUsed" number',
      'port output has no "trace" array',
      'port output has "tapeUsed": -1, not a whole number of 0 or more',
      'port output has "tapeUsed": 1.5, not a whole number of 0 or more',
      undefined,
    ]);
    assert.deepEqual([results.at(-1).passed, results.at(-1).cases], [1, 1]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a crashed Node port whose message goes on in lines that are not indented keeps its Error line", () => {
  const crash = { cmd: ["node", "-e", "throw new Error('boom\\ndetail')"] };
  const root = makeRoot({ a: { crash } });
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.equal(r.failures.length, 1);
    assert.match(r.failures[0].problem, /^port exited 1: Error: boom \| at \[eval\]:1:\d+$/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a game with no recorded cases fails and says to record", () => {
  const root = makeRoot({ a: { web: {} }, b: { web: {} } });
  fs.rmSync(path.join(root, "games", "a", "cases", "one.json"));
  try {
    const lines = [];
    const results = verifyGames(root, ["a", "b"], null, (l) => lines.push(l));
    assert.ok(lines.includes("  FAIL no recorded cases in games/a/cases; run: rea-games record a"), lines.join("\n"));
    assert.deepEqual(summaryLines(results), [
      "a / web  => FAIL no recorded cases in games/a/cases; run: rea-games record a",
      "b / web  => 1/1 cases identical, 2 inputs, 2 recorded states",
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a game with no recorded cases fails before running build", () => {
  const marker = path.join(os.tmpdir(), `rea-games-build-marker-${process.pid}-${Date.now()}`);
  const root = makeRoot({
    a: {
      web: {
        build: ["node", "-e", `require('fs').writeFileSync(${JSON.stringify(marker)}, 'built')`],
        cmd: ["node", "-e", ""],
      },
    },
  });
  fs.rmSync(path.join(root, "games", "a", "cases", "one.json"));
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.equal(r.error, "no recorded cases in games/a/cases; run: rea-games record a");
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(marker, { force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a missing port command is named once, not once per case", () => {
  const missing = { cmd: ["rea-games-no-such-command"] };
  const root = makeRoot({ a: { missing } });
  fs.copyFileSync(path.join(root, "games", "a", "cases", "one.json"), path.join(root, "games", "a", "cases", "two.json"));
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual([r.cases, r.passed], [2, 0]);
    assert.deepEqual(r.failures.map((f) => f.problem), ["rea-games-no-such-command not found"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port without a usable cmd names the game.json, the port and the missing cmd, once (issue #206)", () => {
  const root = makeRoot({ a: { web: {}, typo: {}, empty: {}, string: {}, num: {}, obj: {}, last: {} } });
  const gameJson = path.join(root, "games", "a", "game.json");
  const meta = JSON.parse(fs.readFileSync(gameJson, "utf8"));
  meta.ports.web = { play: "ports/web/index.html" };
  meta.ports.typo = { command: ["node", "port.mjs"] };
  meta.ports.empty = { cmd: [] };
  meta.ports.string = { cmd: "node port.mjs" };
  meta.ports.num = { cmd: [5] };
  meta.ports.obj = { cmd: ["node", {}] };
  fs.writeFileSync(gameJson, JSON.stringify(meta));
  fs.copyFileSync(path.join(root, "games", "a", "cases", "one.json"), path.join(root, "games", "a", "cases", "two.json"));
  try {
    const lines = [];
    const results = verifyGames(root, ["a"], null, (l) => lines.push(l));
    const why = 'has no "cmd" (the command verify runs, a non-empty array such as ["node", "ports/web/run.mjs"])';
    const whyStrings = 'has a "cmd" that is not a non-empty array of strings, such as ["node", "ports/web/run.mjs"]';
    assert.deepEqual(results.map((r) => [r.port, r.error, r.failures.length]), [
      ["web", `the web port in games/a/game.json ${why}`, 0],
      ["typo", `the typo port in games/a/game.json ${why}`, 0],
      ["empty", `the empty port in games/a/game.json ${why}`, 0],
      ["string", `the string port in games/a/game.json ${why}`, 0],
      ["num", `the num port in games/a/game.json ${whyStrings}`, 0],
      ["obj", `the obj port in games/a/game.json ${whyStrings}`, 0],
      ["last", undefined, 0],
    ]);
    assert.equal(lines.filter((l) => l.includes("the web port in games/a/game.json")).length, 1, lines.join("\n"));
    assert.equal(lines.filter((l) => l.includes("the num port in games/a/game.json")).length, 1, lines.join("\n"));
    assert.deepEqual([results.at(-1).passed, results.at(-1).cases], [2, 2]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port entry that is not an object names the game.json, the port and its type", () => {
  const root = makeRoot({ a: { nil: {}, off: {}, arr: {}, last: {} } });
  const gameJson = path.join(root, "games", "a", "game.json");
  const meta = JSON.parse(fs.readFileSync(gameJson, "utf8"));
  meta.ports.nil = null;
  meta.ports.off = false;
  meta.ports.arr = [];
  fs.writeFileSync(gameJson, JSON.stringify(meta));
  try {
    const results = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual(results.map((r) => [r.port, r.error]), [
      ["nil", 'the nil port in games/a/game.json is null, not an object such as { "cmd": ["node", "ports/web/run.mjs"] }'],
      ["off", 'the off port in games/a/game.json is boolean, not an object such as { "cmd": ["node", "ports/web/run.mjs"] }'],
      ["arr", 'the arr port in games/a/game.json is an array, not an object such as { "cmd": ["node", "ports/web/run.mjs"] }'],
      ["last", undefined],
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port build that is not a non-empty array of strings names the game.json and the port (issue #259)", () => {
  const root = makeRoot({ a: { string: {}, empty: {}, mixed: {}, none: {}, last: {} } });
  const gameJson = path.join(root, "games", "a", "game.json");
  const meta = JSON.parse(fs.readFileSync(gameJson, "utf8"));
  meta.ports.string.build = "cargo build --release";
  meta.ports.empty.build = [];
  meta.ports.mixed.build = ["cargo", 1];
  fs.writeFileSync(gameJson, JSON.stringify(meta));
  try {
    const results = verifyGames(root, ["a"], null, quiet);
    const why = 'has a "build" that is not a non-empty array of strings, such as ["cargo", "build", "--release"]';
    assert.deepEqual(results.map((r) => [r.port, r.error, r.failures.length]), [
      ["string", `the string port in games/a/game.json ${why}`, 0],
      ["empty", `the empty port in games/a/game.json ${why}`, 0],
      ["mixed", `the mixed port in games/a/game.json ${why}`, 0],
      ["none", undefined, 0],
      ["last", undefined, 0],
    ]);
    assert.deepEqual([results[3].passed, results[3].cases], [1, 1]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port cmd or build whose program is empty names the game.json and port (issue #363)", () => {
  const root = makeRoot({ a: { emptyCmd: {}, emptyBuild: {}, emptyArg: {} } });
  const gameJson = path.join(root, "games", "a", "game.json");
  const meta = JSON.parse(fs.readFileSync(gameJson, "utf8"));
  meta.ports.emptyCmd = { cmd: [""] };
  meta.ports.emptyBuild = { build: ["", "--release"], cmd: ["node", "-e", "1"] };
  meta.ports.emptyArg.cmd.push("");
  fs.writeFileSync(gameJson, JSON.stringify(meta));
  try {
    const results = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual(results.map((r) => [r.port, r.error, r.failures.length]), [
      ["emptyCmd", 'the emptyCmd port in games/a/game.json has a "cmd" whose program (the first entry) is empty', 0],
      ["emptyBuild", 'the emptyBuild port in games/a/game.json has a "build" whose program (the first entry) is empty', 0],
      ["emptyArg", undefined, 0],
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a missing Godot names the binary and points to REA_GODOT", () => {
  const root = makeRoot({ a: { godot: { cmd: ["godot", "--headless"] } } });
  const saved = process.env.REA_GODOT;
  process.env.REA_GODOT = path.join(root, "no-godot");
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual(r.failures.map((f) => f.problem), [`${process.env.REA_GODOT} not found (install Godot 4.4 or set REA_GODOT to the binary)`]);
  } finally {
    if (saved === undefined) delete process.env.REA_GODOT; else process.env.REA_GODOT = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an unrunnable port command (EACCES) is named once, not once per case", () => {
  const root = makeRoot({ a: { dir: { cmd: [os.tmpdir()] } } });
  fs.copyFileSync(path.join(root, "games", "a", "cases", "one.json"), path.join(root, "games", "a", "cases", "two.json"));
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual([r.cases, r.passed], [2, 0]);
    assert.deepEqual(r.failures.map((f) => f.problem), [`${os.tmpdir()} cannot be run (not an executable file)`]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an unrunnable Godot (EACCES) names the binary and points to REA_GODOT", () => {
  const root = makeRoot({ a: { godot: { cmd: ["godot", "--headless"] } } });
  const saved = process.env.REA_GODOT;
  process.env.REA_GODOT = root;
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual(r.failures.map((f) => f.problem), [`${root} cannot be run (not an executable file; set REA_GODOT to the Godot 4.4 binary)`]);
  } finally {
    if (saved === undefined) delete process.env.REA_GODOT; else process.env.REA_GODOT = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port killed by a signal says which signal", () => {
  const killed = { cmd: ["node", "-e", "process.kill(process.pid, 'SIGKILL')"] };
  const root = makeRoot({ a: { killed } });
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual(r.failures.map((f) => f.problem), ["port was killed by SIGKILL"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port that exits non-zero with nothing on stderr says so instead of a dangling colon", () => {
  const exited = { cmd: ["node", "-e", "process.exit(3)"] };
  const root = makeRoot({ a: { exited } });
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual(r.failures.map((f) => f.problem), ["port exited 3 (nothing on stderr)"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("crashReason drops blank lines, the Node.js version line, and Rust's backtrace hint, and keeps a panic's location and message", () => {
  const node = "[eval]:1\nthrow new Error('boom')\n^\n\nError: boom\n    at [eval]:1:7\n    at runScriptInThisContext (node:internal/vm:209:10)\n\nNode.js v22.23.5\n";
  assert.equal(crashReason(node), "Error: boom | at [eval]:1:7");
  const panic = "thread 'main' panicked at src/main.rs:3:5:\nboom\nnote: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\n";
  assert.equal(crashReason(panic), "thread 'main' panicked at src/main.rs:3:5: | boom");
  const panicCrlf = "thread 'main' (2527804) panicked at runner/src/main.rs:60:22:\r\nunknown input jump\r\nnote: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\r\n";
  assert.equal(crashReason(panicCrlf), "thread 'main' (2527804) panicked at runner/src/main.rs:60:22: | unknown input jump");
  const unrelatedNote = "thread 'main' panicked at src/main.rs:3:5:\nboom\nnote: custom context\n";
  assert.equal(crashReason(unrelatedNote), "boom | note: custom context");
  assert.equal(crashReason(""), "");
});

test("crashReason takes the last message, not an error logged before it", () => {
  const recovered = "Error: recovered\n    at retry (runner.mjs:1:1)\nfatal: boom\n";
  assert.equal(crashReason(recovered), "at retry (runner.mjs:1:1) | fatal: boom");
  const logged = "Error: warning first\n    at warn (runner.mjs:1:1)\nrunner.mjs:2\nthrow new Error('boom')\n^\n\nError: boom\n    at runner.mjs:2:7\n\nNode.js v22.23.5\n";
  assert.equal(crashReason(logged), "Error: boom | at runner.mjs:2:7");
  const props = "Error: ENOENT: no such file or directory, open 'x'\n    at Object.openSync (node:fs:553:18)\n    at main (runner.mjs:1:4) {\n  errno: -2,\n  code: 'ENOENT'\n}\n\nNode.js v22.23.5\n";
  assert.equal(crashReason(props), "Error: ENOENT: no such file or directory, open 'x' | at Object.openSync (node:fs:553:18)");
});

test("crashReason keeps an error whose message goes on in indented lines before its stack", () => {
  const detail = "Error: boom\n  detail\n    at main (runner.mjs:1:1)\n    at start (runner.mjs:2:1)\n";
  assert.equal(crashReason(detail), "Error: boom | at main (runner.mjs:1:1)");
  const diff = "AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:\n+ actual - expected\n\n  {\n+   a: 1\n-   a: 2\n  }\n\n    at main (runner.mjs:1:1)\n    at start (runner.mjs:2:1) {\n  code: 'ERR_ASSERTION',\n  operator: 'deepStrictEqual'\n}\n\nNode.js v22.23.5\n";
  assert.equal(crashReason(diff), "AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal: | at main (runner.mjs:1:1)");
});

test("crashReason starts at the line where the error begins when its message goes on in lines that are not indented", () => {
  const multi = "[eval]:1\nthrow new Error(\"boom\\ndetail\")\n^\n\nError: boom\ndetail\n    at [eval]:1:7\n    at runScriptInThisContext (node:internal/vm:209:10)\n\nNode.js v22.23.1\n";
  assert.equal(crashReason(multi), "Error: boom | at [eval]:1:7");
  const typed = "TypeError: bad input\nexpected a number\ngot a string\n    at main (runner.mjs:1:1)\n";
  assert.equal(crashReason(typed), "TypeError: bad input | at main (runner.mjs:1:1)");
  const logged = "Error: warning first\n    at warn (runner.mjs:1:1)\nOops: boom\ndetail\n    at main (runner.mjs:2:1)\n";
  assert.equal(crashReason(logged), "detail | at main (runner.mjs:2:1)");
});

test("a game with no cases folder fails the same way as an empty one", () => {
  const root = makeRoot({ a: { web: {} }, b: { web: {} } });
  fs.rmSync(path.join(root, "games", "a", "cases"), { recursive: true });
  try {
    const lines = [];
    const results = verifyGames(root, ["a", "b"], null, (l) => lines.push(l));
    assert.ok(lines.includes("  FAIL no recorded cases in games/a/cases; run: rea-games record a"), lines.join("\n"));
    assert.deepEqual(summaryLines(results), [
      "a / web  => FAIL no recorded cases in games/a/cases; run: rea-games record a",
      "b / web  => 1/1 cases identical, 2 inputs, 2 recorded states",
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a truncated case names its file and the other cases still run", () => {
  const root = makeRoot({ a: { web: {} } });
  const cases = path.join(root, "games", "a", "cases");
  fs.copyFileSync(path.join(cases, "one.json"), path.join(cases, "two.json"));
  fs.writeFileSync(path.join(cases, "one.json"), '{"inputs":[');
  try {
    const lines = [];
    const [r] = verifyGames(root, ["a"], null, (l) => lines.push(l));
    assert.equal(r.error, undefined);
    assert.deepEqual([r.cases, r.passed], [2, 1]);
    assert.deepEqual(r.failures, [{ file: "one.json", problem: "cannot read the case (Unexpected end of JSON input)" }]);
    assert.ok(lines.includes("  FAIL one.json: cannot read the case (Unexpected end of JSON input)"), lines.join("\n"));
    assert.ok(lines.includes("  ok   two.json  (2 inputs)"), lines.join("\n"));
    assert.deepEqual(summaryLines([r]), ["a / web  => FAIL 1/2 cases identical, 2 inputs, 2 recorded states"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a .json.gz that is not gzip names its file and the other cases still run", () => {
  const root = makeRoot({ a: { web: {} } });
  const cases = path.join(root, "games", "a", "cases");
  fs.writeFileSync(path.join(cases, "bad.json.gz"), "notgzip");
  try {
    const lines = [];
    const [r] = verifyGames(root, ["a"], null, (l) => lines.push(l));
    assert.equal(r.error, undefined);
    assert.deepEqual([r.cases, r.passed], [2, 1]);
    assert.deepEqual(r.failures, [{ file: "bad.json.gz", problem: "cannot read the case (incorrect header check)" }]);
    assert.ok(lines.includes("  FAIL bad.json.gz: cannot read the case (incorrect header check)"), lines.join("\n"));
    assert.ok(lines.includes("  ok   one.json  (2 inputs)"), lines.join("\n"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("verify does not give the port the trace it is checked against (issue #243)", () => {
  // An echo port used to pass every case because verify sent the whole case,
  // trace included. It must now fail because the port never sees a trace.
  const echo = `let s = "";
process.stdin.on("data", (d) => (s += d));
process.stdin.on("end", () => {
  const c = JSON.parse(s);
  process.stdout.write(JSON.stringify({ trace: c.trace, tapeUsed: c.tape.length }));
});
`;
  const root = makeRoot({ a: { web: { cmd: ["node", "echo.mjs"] } } });
  try {
    fs.writeFileSync(path.join(root, "games", "a", "echo.mjs"), echo);
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual([r.cases, r.passed], [1, 0]);
    assert.deepEqual(r.failures, [
      { file: "one.json", problem: 'port output has no "trace" array' },
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// A port that answers like ECHO_PORT, after `change` has had its way with the answer.
const portThat = (change) => `let s = "";
process.stdin.on("data", (d) => (s += d));
process.stdin.on("end", () => {
  const c = JSON.parse(s);
  const out = { trace: ${JSON.stringify(RECORDED_TRACE)}, tapeUsed: c.tape.length };
  (${change})(out);
  process.stdout.write(JSON.stringify(out));
});
`;

test("verify names where the trace differs and how many random numbers a port used (issue #200)", () => {
  const ports = {
    trace: portThat("(out) => { out.trace[1].s = 7; }"),
    tape: portThat("(out) => { out.tapeUsed = 0; }"),
    both: portThat("(out) => { out.trace[0].s = 5; out.tapeUsed = 3; }"),
  };
  const root = makeRoot(Object.fromEntries(Object.keys(ports).map((name) => [name, { web: { cmd: ["node", "answer.mjs"] } }])));
  try {
    for (const [name, code] of Object.entries(ports)) fs.writeFileSync(path.join(root, "games", name, "answer.mjs"), code);
    const results = verifyGames(root, Object.keys(ports), null, quiet);
    assert.deepEqual(results.map((r) => [r.name, r.passed, r.failures]), [
      ["trace", 0, [{ file: "one.json", problem: "trace differs at trace[1].s: 1 != 7" }]],
      ["tape", 0, [{ file: "one.json", problem: "used 0 of the 1 recorded random numbers" }]],
      // A differing trace is reported first: the random-number count is only checked on an identical trace.
      ["both", 0, [{ file: "one.json", problem: "trace differs at trace[0].s: 0 != 5" }]],
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port may print its result as pretty-printed JSON, after a banner or not (issue #199)", () => {
  const answer = (before, indent) =>
    `let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { const c = JSON.parse(s); ` +
    `process.stdout.write(${JSON.stringify(before)} + JSON.stringify({ trace: ${JSON.stringify(RECORDED_TRACE)}, tapeUsed: c.tape.length }, null, ${indent}) + "\\n"); });\n`;
  const ports = {
    pretty: answer("", 2),
    banner: answer("Godot Engine v4.4.1.stable\n", 0),
    bannerpretty: answer("Godot Engine v4.4.1.stable\n\n", 2),
    notjson: 'process.stdout.write("hello\\n{ not json\\n");\n',
  };
  const root = makeRoot(Object.fromEntries(Object.keys(ports).map((name) => [name, { web: { cmd: ["node", "answer.mjs"] } }])));
  try {
    for (const [name, code] of Object.entries(ports)) fs.writeFileSync(path.join(root, "games", name, "answer.mjs"), code);
    const results = verifyGames(root, Object.keys(ports), null, quiet);
    assert.deepEqual(results.map((r) => [r.name, r.passed, r.failures[0]?.problem]), [
      ["pretty", 1, undefined],
      ["banner", 1, undefined],
      ["bannerpretty", 1, undefined],
      ["notjson", 0, `port printed something that is not JSON (${parseMessage("{ not json\n")})`],
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// The wording of JSON.parse errors differs between Node versions, so ask this Node for it.
function parseMessage(text) {
  try { JSON.parse(text); } catch (e) { return e.message; }
  throw new Error("expected the text not to parse");
}

test("a port whose output is not JSON is failed with what it printed (issue #260)", () => {
  const prints = (text) => `process.stdout.write(${JSON.stringify(text)});\n`;
  const ports = {
    plain: prints("hello from the port\ntrace: [1, 2, 3]\n"),
    blankfirst: prints("\n  \nhello after blank lines\n"),
    silent: prints(""),
    spaces: prints("\n  \n"),
    long: prints(`${"x".repeat(200)}\nsecond line\n`),
    comma: prints('{"trace": [],}\n'),
    pretty: prints('{\n  "trace": [],\n}\n'),
  };
  const root = makeRoot(Object.fromEntries(Object.keys(ports).map((name) => [name, { web: { cmd: ["node", "answer.mjs"] } }])));
  try {
    for (const [name, code] of Object.entries(ports)) fs.writeFileSync(path.join(root, "games", name, "answer.mjs"), code);
    const results = verifyGames(root, Object.keys(ports), null, quiet);
    const problems = Object.fromEntries(results.map((r) => [r.name, r.failures[0]?.problem]));
    const head = "port printed something that is not JSON";
    assert.equal(problems.plain, `${head}: "hello from the port"`);
    assert.equal(problems.blankfirst, `${head}: "hello after blank lines"`);
    assert.equal(problems.silent, `${head}: (no output)`);
    assert.equal(problems.spaces, `${head}: (no output)`);
    assert.equal(problems.long, `${head}: "${"x".repeat(80)}..."`);
    assert.equal(problems.comma, `${head} (${parseMessage('{"trace": [],}')})`);
    assert.equal(problems.pretty, `${head} (${parseMessage('{\n  "trace": [],\n}\n').replace(/\s+/g, " ")})`);
    for (const p of Object.values(problems)) assert.ok(!p.includes("\n"), "the message stays on one line");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("crashReason ignores colour codes, so FORCE_COLOR does not hide the error", () => {
  const grey = (l) => `\u001b[90m${l}\u001b[39m`;
  const coloured = `[eval]:1\nthrow new Error('boom')\n^\n\nError: boom\n${grey("    at [eval]:1:7")}\n${grey("    at runScriptInThisContext (node:internal/vm:209:10)")}\n\nNode.js v22.23.5\n`;
  assert.equal(crashReason(coloured), "Error: boom | at [eval]:1:7");
  const red = `\u001b[31mError: boom\u001b[39m\n${grey("    at main (runner.mjs:1:1)")}\n`;
  assert.equal(crashReason(red), "Error: boom | at main (runner.mjs:1:1)");
});

test("a trace that differs in an early frame is named before a length mismatch, with its trace path", () => {
  const short = portThat("(out) => { out.trace.pop(); out.trace[0].s = 9; }");
  const root = makeRoot({ a: { web: { cmd: ["node", "answer.mjs"] } } });
  try {
    fs.writeFileSync(path.join(root, "games", "a", "answer.mjs"), short);
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual(r.failures, [{ file: "one.json", problem: "trace differs at trace[0].s: 0 != 9" }]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a case of the wrong shape is named and the other cases still run", () => {
  const root = makeRoot({ a: { web: {} } });
  const cases = path.join(root, "games", "a", "cases");
  const good = fs.readFileSync(path.join(cases, "one.json"), "utf8");
  const wrong = { "a-null.json": "null", "b-notape.json": '{"inputs":[],"trace":[]}', "c-array.json": "[]", "d-inputs.json": '{"inputs":{},"tape":[],"trace":[]}', "e-trace.json": '{"inputs":[],"tape":[],"trace":null}', "f-empty.json": '{"inputs":[0],"tape":[],"trace":[]}' };
  for (const [f, raw] of Object.entries(wrong)) fs.writeFileSync(path.join(cases, f), raw);
  fs.writeFileSync(path.join(cases, "z-last.json"), good);
  try {
    const lines = [];
    const [r] = verifyGames(root, ["a"], null, (l) => lines.push(l));
    assert.equal(r.error, undefined);
    assert.deepEqual([r.cases, r.passed], [8, 2]);
    assert.deepEqual(r.failures.map((f) => f.file), Object.keys(wrong));
    for (const f of r.failures) assert.match(f.problem, /^cannot read the case \(/, f.file);
    assert.match(r.failures[1].problem, /no "tape" array/);
    assert.equal(r.failures[5].problem, 'cannot read the case ("trace" is empty; it starts with the state before the first input)');
    assert.ok(lines.includes("  ok   z-last.json  (2 inputs)"), lines.join("\n"));
    assert.ok(lines.some((l) => l.startsWith("  => 2/8 cases identical")), lines.join("\n"));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const alive = (pid) => {
  try {
    return fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1][0] !== "Z";
  } catch {
    try { process.kill(pid, 0); return process.platform !== "linux"; } catch { return false; }
  }
};
// SIGKILL is delivered a moment after kill() returns, so the helper gets a short, bounded time to be gone.
const gone = (pid) => {
  for (let i = 0; i < 100 && alive(pid); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  return !alive(pid);
};
const posix = { skip: process.platform === "win32" && "needs process groups" };

test("a port that ignores SIGTERM is stopped at the time limit, not when it feels like exiting", posix, () => {
  const stubborn = 'process.on("SIGTERM", () => {}); setTimeout(() => process.exit(0), 6000); setInterval(() => {}, 1000);';
  const root = makeRoot({ a: { web: { cmd: ["node", "-e", stubborn] } } });
  try {
    const t0 = Date.now();
    const [r] = verifyGames(root, ["a"], null, quiet, { timeout: 500 });
    assert.ok(Date.now() - t0 < 4000, `took ${Date.now() - t0} ms`);
    assert.deepEqual(r.failures.map((f) => f.problem), ["port did not finish within 0.5 s"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port that timed out leaves no helper process behind", posix, () => {
  const root = makeRoot({ a: { web: { cmd: ["node", "run.mjs"] } } });
  const pidFile = path.join(root, "helper.pid");
  fs.writeFileSync(path.join(root, "games", "a", "run.mjs"), `import { spawn } from "node:child_process";
import fs from "node:fs";
const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });
fs.writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));
setInterval(() => {}, 1000);
`);
  let pid = 0;
  try {
    const [r] = verifyGames(root, ["a"], null, quiet, { timeout: 2500 });
    assert.deepEqual(r.failures.map((f) => f.problem), ["port did not finish within 2.5 s"]);
    pid = Number(fs.readFileSync(pidFile, "utf8"));
    assert.ok(pid > 0);
    assert.ok(gone(pid), `helper ${pid} is still running`);
  } finally {
    if (pid) try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a port that prints more than the output limit fails the case and says so", () => {
  const loud = 'process.stdout.write("x".repeat(20000));';
  const root = makeRoot({ a: { web: { cmd: ["node", "-e", loud] } } });
  try {
    const [r] = verifyGames(root, ["a"], null, quiet, { maxBuffer: 1000 });
    assert.deepEqual(r.failures.map((f) => f.problem), ["port printed more than 1000 bytes"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("REA_GODOT as a relative path is found from the directory verify was run in", posix, () => {
  const root = makeRoot({ a: { godot: { cmd: ["godot", "port.mjs"] } } });
  fs.writeFileSync(path.join(root, "fakegodot"), '#!/bin/sh\nexec node "$@"\n', { mode: 0o755 });
  const saved = process.env.REA_GODOT;
  const cwd = process.cwd();
  process.env.REA_GODOT = "./fakegodot";
  process.chdir(root);
  try {
    const [r] = verifyGames(root, ["a"], null, quiet);
    assert.deepEqual([r.passed, r.failures], [1, []]);
  } finally {
    process.chdir(cwd);
    if (saved === undefined) delete process.env.REA_GODOT; else process.env.REA_GODOT = saved;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
