// Run with: npm test
// lib/serve.mjs: the static server the demo scripts use serves one folder, to this machine only.
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveDir } from "../lib/serve.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// a raw request, so that nothing normalizes the path on the way
function raw(port, target) {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(`GET ${target} HTTP/1.0\r\nHost: localhost\r\n\r\n`));
    let data = "";
    s.on("data", (d) => { data += d; });
    s.on("end", () => {
      const [head, ...body] = data.split("\r\n\r\n");
      const lines = head.split("\r\n");
      resolve({ status: Number(lines[0].split(" ")[1]), type: (lines.find((l) => /^content-type:/i.test(l)) ?? "").split(": ")[1], body: body.join("\r\n\r\n") });
    });
    s.on("error", reject);
  });
}

function tree() {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-serve-"));
  const dir = path.join(top, "site");
  fs.mkdirSync(path.join(dir, "sub"), { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), "<p>home</p>");
  fs.writeFileSync(path.join(dir, "game.mjs"), "export {};");
  fs.writeFileSync(path.join(dir, "style.css"), "p{}");
  fs.writeFileSync(path.join(dir, "sub", "index.html"), "<p>sub</p>");
  fs.writeFileSync(path.join(top, "site-secret.txt"), "secret");
  fs.writeFileSync(path.join(top, "secret.txt"), "secret");
  return { top, dir };
}

test("serves the folder on 127.0.0.1 only, with the right content types", async () => {
  const t = tree();
  const s = await serveDir(t.dir);
  try {
    assert.equal(s.url, `http://127.0.0.1:${s.port}`);
    assert.equal(s.server.address().address, "127.0.0.1");
    const home = await raw(s.port, "/");
    assert.deepEqual([home.status, home.type, home.body], [200, "text/html", "<p>home</p>"]);
    assert.equal((await raw(s.port, "/index.html?x=1")).body, "<p>home</p>");
    assert.equal((await raw(s.port, "/game.mjs")).type, "text/javascript");
    assert.equal((await raw(s.port, "/style.css")).type, "text/css");
    fs.writeFileSync(path.join(t.dir, "LOGO.PNG"), "png");
    assert.equal((await raw(s.port, "/LOGO.PNG")).type, "image/png");
    assert.equal((await raw(s.port, "/sub/")).body, "<p>sub</p>");
    assert.equal((await raw(s.port, "/nope.js")).status, 404);
    assert.equal((await raw(s.port, "/sub")).status, 404);
  } finally { await s.close(); fs.rmSync(t.top, { recursive: true, force: true }); }
});

test("nothing outside the folder is served: dot segments, encoded dot segments, a sibling with the same prefix", async () => {
  const t = tree();
  const s = await serveDir(t.dir);
  try {
    for (const target of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/sub/../../secret.txt", "/../site-secret.txt", "/../site/../secret.txt", `/..${t.top}/secret.txt`]) {
      const r = await raw(s.port, target);
      assert.ok([403, 404].includes(r.status), `${target} -> ${r.status}`);
      assert.doesNotMatch(r.body, /secret/, target);
    }
    assert.equal((await raw(s.port, "/%zz")).status, 400);
    assert.equal((await raw(s.port, "/%00")).status, 400);
  } finally { await s.close(); fs.rmSync(t.top, { recursive: true, force: true }); }
});

test("close() stops the server even with a connection left open", async () => {
  const t = tree();
  const s = await serveDir(t.dir);
  const idle = net.connect(s.port, "127.0.0.1");
  await new Promise((r) => idle.once("connect", r));
  await s.close();
  await assert.rejects(new Promise((resolve, reject) => { const c = net.connect(s.port, "127.0.0.1", () => { c.destroy(); resolve(); }); c.on("error", reject); }), /ECONNREFUSED/);
  idle.destroy();
  fs.rmSync(t.top, { recursive: true, force: true });
});

const demos = fs.readdirSync(path.join(root, "scripts")).filter((f) => /^demo-.*\.mjs$/.test(f));

test("every demo script serves its pages through lib/serve.mjs, not a server of its own", () => {
  assert.ok(demos.length > 0);
  for (const f of demos) {
    const src = fs.readFileSync(path.join(root, "scripts", f), "utf8");
    assert.match(src, /from "\.\.\/lib\/serve\.mjs"/, f);
    assert.doesNotMatch(src, /createServer|\.listen\(/, f);
  }
});

test("every demo script lets PYTHON pick the Python that runs compose.py", () => {
  assert.ok(demos.length > 0);
  for (const f of demos) {
    const src = fs.readFileSync(path.join(root, "scripts", f), "utf8");
    const call = src.match(/execFileSync\(([^,]+),\s*\[[^\]]*compose\.py/);
    assert.ok(call, `${f}: expected execFileSync(..., [...compose.py...])`);
    let expr = call[1].trim();
    if (/^[A-Za-z_$][\w$]*$/.test(expr)) {
      const decl = src.match(new RegExp(`(?:const|let|var)\\s+${expr}\\s*=\\s*([^;\\n]+)`));
      assert.ok(decl, `${f}: could not find declaration for ${expr}`);
      expr = decl[1].trim();
    }
    assert.match(expr, /^process\.env\.PYTHON\b/, `${f}: compose.py runner must read process.env.PYTHON first, got ${expr}`);
  }
});

test("every demo script reads a case that is not packed yet, and removes its temp folder", () => {
  for (const f of demos) {
    const src = fs.readFileSync(path.join(root, "scripts", f), "utf8");
    if (src.includes("/cases")) assert.match(src, /existsSync\(\w+( \+ "\.gz")?\) \?/, `${f} must read an unpacked .json as well as a .json.gz`);
    assert.match(src, /finally \{[\s\S]*fs\.rmSync\(tmp, \{ recursive: true, force: true \}\)/, `${f} must remove its temp folder`);
    assert.match(src, /finally \{\s*await Promise\.allSettled\(\[/, `${f} must close everything even when closing the browser fails`);
  }
});

test("demo-blocks names a case that does not exist, lists the ones there are, and exits 2 before starting a browser", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-demo-case-"));
  try {
    // a stand-in for Playwright: launching a browser leaves a mark
    fs.mkdirSync(path.join(dir, "pw"));
    fs.writeFileSync(path.join(dir, "pw", "package.json"), '{"type":"commonjs"}');
    fs.writeFileSync(path.join(dir, "pw", "index.js"), 'exports.chromium = { launch: async () => { require("fs").writeFileSync(process.env.FAKE_PW_MARK, ""); throw new Error("launched"); } };');
    const tmp = path.join(dir, "tmp");
    fs.mkdirSync(tmp);
    const mark = path.join(dir, "launched");
    const env = { ...process.env, PLAYWRIGHT_PATH: path.join(dir, "pw"), FAKE_PW_MARK: mark, TMPDIR: tmp };
    delete env.NODE_PATH;
    const r = spawnSync(process.execPath, [path.join(root, "scripts/demo-blocks.mjs"), path.join(dir, "out.gif"), "bot-quads-33m"], { cwd: root, env, encoding: "utf8" });
    assert.equal(r.status, 2, r.stderr);
    const lines = r.stderr.trim().split("\n");
    assert.equal(lines.length, 1, r.stderr);
    const cases = [...new Set(fs.readdirSync(path.join(root, "games/blocks/cases")).filter((f) => /\.json(\.gz)?$/.test(f)).map((f) => f.replace(/\.json(\.gz)?$/, "")))].sort();
    assert.ok(cases.includes("bot-quads-33ms"));
    assert.equal(lines[0], `demo-blocks: no case "bot-quads-33m" in games/blocks/cases (cases: ${cases.join(", ")})`);
    assert.equal(fs.existsSync(mark), false, "no browser was launched");
    assert.deepEqual(fs.readdirSync(tmp), [], "no temp folder was made");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("all other case-reading demo scripts name a missing case and exit 2 before starting a browser", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-demo-cases-"));
  try {
    fs.mkdirSync(path.join(dir, "pw"));
    fs.writeFileSync(path.join(dir, "pw", "package.json"), '{"type":"commonjs"}');
    fs.writeFileSync(path.join(dir, "pw", "index.js"), 'exports.chromium = { launch: async () => { require("fs").writeFileSync(process.env.FAKE_PW_MARK, ""); throw new Error("launched"); } };');
    const tmp = path.join(dir, "tmp");
    fs.mkdirSync(tmp);
    const mark = path.join(dir, "launched");
    const env = { ...process.env, PLAYWRIGHT_PATH: path.join(dir, "pw"), FAKE_PW_MARK: mark, TMPDIR: tmp };
    delete env.NODE_PATH;
    for (const [script, game] of [
      ["demo-canvas-bird.mjs", "canvas-bird"],
      ["demo-cruel-mines.mjs", "cruel-mines"],
      ["demo-dino.mjs", "dino"],
      ["demo-snake.mjs", "snake"],
    ]) {
      const r = spawnSync(process.execPath, [path.join(root, "scripts", script), path.join(dir, "out.gif"), "no-such-case"], { cwd: root, env, encoding: "utf8" });
      assert.equal(r.status, 2, `${script}: ${r.stderr}`);
      const lines = r.stderr.trim().split("\n");
      assert.equal(lines.length, 1, `${script}: ${r.stderr}`);
      assert.match(lines[0], new RegExp(`^${script.replace(".mjs", "")}: no case "no-such-case" in games/${game}/cases \\(cases: `));
    }
    assert.equal(fs.existsSync(mark), false, "no browser was launched");
    assert.deepEqual(fs.readdirSync(tmp), [], "no temp folder was made");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("demo scripts reject invalid intervals and step counts before loading Playwright", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-demo-every-"));
  try {
    const pw = path.join(dir, "pw");
    fs.mkdirSync(pw);
    fs.writeFileSync(path.join(pw, "package.json"), '{"type":"commonjs"}');
    fs.writeFileSync(path.join(pw, "index.js"), `
      require("fs").writeFileSync(process.env.FAKE_PW_MARK, "");
      exports.chromium = { launch: async () => { throw new Error("a browser was started"); } };
    `);
    const mark = path.join(dir, "loaded");
    const env = { ...process.env, PLAYWRIGHT_PATH: pw, FAKE_PW_MARK: mark };
    delete env.NODE_PATH;
    for (const [script, name] of [
      ["demo-blocks", "bot-quads-33ms"],
      ["demo-canvas-bird", "bot-aims-low"],
      ["demo-dino", "bot-late-jumper"],
      ["demo-snake", "win-tiny"],
    ]) {
      const fields = script === "demo-dino" ? ["every-Nth-step"] : ["every-Nth-step", "steps"];
      for (const field of fields) {
        for (const value of ["abc", "0", "-1", "1.5", "Infinity"]) {
          const args = field === "steps" ? ["1", value] : [value];
          const r = spawnSync(process.execPath, [path.join(root, "scripts", `${script}.mjs`), path.join(dir, "out.gif"), name, ...args], { cwd: root, env, encoding: "utf8" });
          assert.equal(r.status, 2, `${script} ${field} ${value}: ${r.stderr}`);
          assert.equal(r.stderr, `${script}: ${field} must be a whole number of 1 or more, got "${value}"\n`);
          assert.equal(r.stdout, "");
          assert.equal(fs.existsSync(mark), false, `${script} must not load Playwright or launch a browser`);
        }
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("demo-2048 rejects an invalid moves count before loading Playwright", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-demo-2048-"));
  try {
    const pw = path.join(dir, "pw");
    fs.mkdirSync(pw);
    fs.writeFileSync(path.join(pw, "package.json"), '{"type":"commonjs"}');
    fs.writeFileSync(path.join(pw, "index.js"), `
      require("fs").writeFileSync(process.env.FAKE_PW_MARK, "");
      exports.chromium = { launch: async () => { throw new Error("a browser was started"); } };
    `);
    const mark = path.join(dir, "loaded");
    const env = { ...process.env, PLAYWRIGHT_PATH: pw, FAKE_PW_MARK: mark };
    delete env.NODE_PATH;
    for (const value of ["abc", "0", "-1", "1.5"]) {
      const r = spawnSync(process.execPath, [path.join(root, "scripts", "demo-2048.mjs"), path.join(dir, "out.gif"), value], { cwd: root, env, encoding: "utf8" });
      assert.equal(r.status, 2, `${value}: ${r.stderr}`);
      assert.equal(r.stderr, `demo-2048: moves must be a whole number of 1 or more, got "${value}"\n`);
      assert.equal(r.stdout, "");
      assert.equal(fs.existsSync(mark), false, "demo-2048 must not load Playwright or launch a browser");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("demo-cruel-mines rejects an out-of-range or invalid board before starting a browser", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-demo-cruel-"));
  try {
    const pw = path.join(dir, "pw");
    fs.mkdirSync(pw);
    fs.writeFileSync(path.join(pw, "package.json"), '{"type":"commonjs"}');
    fs.writeFileSync(path.join(pw, "index.js"), `
      exports.chromium = { launch: async () => { require("fs").writeFileSync(process.env.FAKE_PW_MARK, ""); throw new Error("a browser was started"); } };
    `);
    const mark = path.join(dir, "launched");
    const env = { ...process.env, PLAYWRIGHT_PATH: pw, FAKE_PW_MARK: mark };
    delete env.NODE_PATH;
    for (const [args, expected] of [
      [["win-8x8"], "demo-cruel-mines: win-8x8 has boards 0 to 0, got 2\n"],
      [["greedy-guesses", "3"], "demo-cruel-mines: greedy-guesses has boards 0 to 2, got 3\n"],
      [["greedy-guesses", "abc"], "demo-cruel-mines: greedy-guesses has boards 0 to 2, got abc\n"],
    ]) {
      const r = spawnSync(process.execPath, [path.join(root, "scripts", "demo-cruel-mines.mjs"), path.join(dir, "out.gif"), ...args], { cwd: root, env, encoding: "utf8" });
      assert.equal(r.status, 2, `${args.join(" ")}: ${r.stderr}`);
      assert.equal(r.stderr, expected);
      assert.equal(r.stdout, "");
      assert.equal(fs.existsSync(mark), false, `${args.join(" ")} must not start a browser`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("demo scripts print usage for --help and -h, and refuse an unknown option, before loading Playwright", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-demo-help-"));
  try {
    const mark = path.join(dir, "loaded");
    const pw = path.join(dir, "pw");
    fs.mkdirSync(pw);
    fs.writeFileSync(path.join(pw, "package.json"), '{"type":"commonjs"}');
    fs.writeFileSync(path.join(pw, "index.js"), 'require("fs").writeFileSync(process.env.FAKE_PW_MARK, "");');
    const env = { ...process.env, PLAYWRIGHT_PATH: pw, FAKE_PW_MARK: mark };
    delete env.NODE_PATH;
    for (const f of demos) {
      const run = (arg) => spawnSync(process.execPath, [path.join(root, "scripts", f), arg], { cwd: dir, env, encoding: "utf8" });
      for (const flag of ["--help", "-h"]) {
        const r = run(flag);
        assert.equal(r.status, 0, `${f} ${flag}: ${r.stderr}`);
        assert.match(r.stdout, new RegExp(`^Usage: node scripts/${f.replace(".", "\\.")} `));
        assert.equal(r.stderr, "");
      }
      const r = run("--nope");
      assert.equal(r.status, 2, `${f} --nope`);
      assert.match(r.stderr, new RegExp(`^${f.replace(".mjs", "")}: unknown option "--nope"`));
      assert.equal(r.stdout, "");
      assert.equal(fs.existsSync(mark), false, `${f} must not load Playwright`);
      assert.deepEqual(fs.readdirSync(dir).sort(), ["pw"], `${f} must not write a file named after the option`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
