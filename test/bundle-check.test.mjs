import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// A copy of what the bundler reads and writes: scripts/, lib/, each game's game.json and web port, and docs/play.
function copyRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rea-bundle-check-")));
  for (const p of ["scripts", "lib", "docs/play"]) fs.cpSync(path.join(root, p), path.join(dir, p), { recursive: true });
  for (const g of fs.readdirSync(path.join(root, "games"))) {
    const src = path.join(root, "games", g);
    if (!fs.existsSync(path.join(src, "game.json"))) continue;
    fs.cpSync(path.join(src, "game.json"), path.join(dir, "games", g, "game.json"));
    const play = Object.values(JSON.parse(fs.readFileSync(path.join(src, "game.json"), "utf8")).ports ?? {}).find((p) => p.play)?.play;
    if (play) fs.cpSync(path.join(src, path.dirname(play)), path.join(dir, "games", g, path.dirname(play)), { recursive: true });
  }
  return dir;
}
const check = (dir) => spawnSync(process.execPath, [path.join(dir, "scripts", "bundle.mjs"), "--check"], { encoding: "utf8" });

test("bundle with an unknown option names it and exits 2 without writing anything", () => {
  const dir = copyRepo();
  try {
    const page = path.join(dir, "docs", "play", "mines.html");
    const before = fs.readFileSync(page, "utf8");
    const r = spawnSync(process.execPath, [path.join(dir, "scripts", "bundle.mjs"), "--chek"], { encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.equal(r.stderr.split("\n")[0], 'bundle.mjs: unknown option "--chek"');
    assert.equal(r.stdout, "");
    assert.equal(fs.readFileSync(page, "utf8"), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle --help and -h print usage, exit 0 and write nothing", () => {
  const dir = copyRepo();
  try {
    const page = path.join(dir, "docs", "play", "mines.html");
    const before = fs.readFileSync(page, "utf8");
    for (const flag of ["--help", "-h"]) {
      const r = spawnSync(process.execPath, [path.join(dir, "scripts", "bundle.mjs"), flag], { encoding: "utf8" });
      assert.equal(r.status, 0, `${flag} exit`);
      assert.match(r.stdout, /^usage: node scripts\/bundle\.mjs/);
      assert.equal(r.stderr, "");
    }
    assert.equal(fs.readFileSync(page, "utf8"), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle validates unknown options before handling help", () => {
  const dir = copyRepo();
  try {
    const page = path.join(dir, "docs", "play", "mines.html");
    const before = fs.readFileSync(page, "utf8");
    for (const args of [["--bogus", "--help"], ["--help", "--bogus"]]) {
      const r = spawnSync(process.execPath, [path.join(dir, "scripts", "bundle.mjs"), ...args], { encoding: "utf8" });
      assert.equal(r.status, 2);
      assert.equal(r.stderr.split("\n")[0], 'bundle.mjs: unknown option "--bogus"');
      assert.equal(r.stdout, "");
    }
    const checkHelp = spawnSync(process.execPath, [path.join(dir, "scripts", "bundle.mjs"), "--check", "--help"], { encoding: "utf8" });
    assert.equal(checkHelp.status, 0);
    assert.match(checkHelp.stdout, /^usage: node scripts\/bundle\.mjs/);
    assert.equal(checkHelp.stderr, "");
    assert.equal(fs.readFileSync(page, "utf8"), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle --check passes when every play page matches its web port", () => {
  const dir = copyRepo();
  try {
    const r = check(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "all play pages up to date\n");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle --check names stale and missing pages, exits 1 and writes nothing", () => {
  const dir = copyRepo();
  try {
    const stale = path.join(dir, "docs", "play", "mines.html");
    fs.appendFileSync(stale, "<!-- edited by hand -->\n");
    const edited = fs.readFileSync(stale, "utf8");
    fs.rmSync(path.join(dir, "docs", "play", "2048.html"));
    const r = check(dir);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "missing docs/play/2048.html\nstale docs/play/mines.html\nrun: node scripts/bundle.mjs to rebuild\n");
    assert.equal(fs.readFileSync(stale, "utf8"), edited);
    assert.equal(fs.existsSync(path.join(dir, "docs", "play", "2048.html")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle --check names a broken game.json on one line, still checks the other pages and exits 1", () => {
  const dir = copyRepo();
  try {
    const mines = fs.readFileSync(path.join(dir, "docs", "play", "mines.html"), "utf8");
    fs.appendFileSync(path.join(dir, "docs", "play", "mines.html"), "<!-- edited by hand -->\n");
    for (const [name, body, message] of [
      ["aa-broken", '{"ports":', /^games\/aa-broken\/game\.json is not valid JSON: /],
      ["aa-multiline", '{\n  "ports": {\n    "web": x\n  }\n}', /^games\/aa-multiline\/game\.json is not valid JSON: .*\\n/],
      ["aa-noports", "{}", /^games\/aa-noports\/game\.json has no "ports" object$/],
    ]) {
      fs.mkdirSync(path.join(dir, "games", name));
      fs.writeFileSync(path.join(dir, "games", name, "game.json"), body);
      // A page built before the game.json broke is not reported as an orphan.
      fs.writeFileSync(path.join(dir, "docs", "play", name + ".html"), "<!-- built before game.json broke -->\n");
      const r = check(dir);
      assert.equal(r.status, 1);
      const lines = r.stderr.trimEnd().split("\n");
      assert.equal(lines.length, 1, r.stderr);
      assert.match(lines[0], message);
      assert.equal(r.stdout, "stale docs/play/mines.html\nrun: node scripts/bundle.mjs to rebuild\n");
      // With nothing stale, the other pages still get their line, worded so it leaves the broken game out.
      fs.writeFileSync(path.join(dir, "docs", "play", "mines.html"), mines);
      const current = check(dir);
      assert.equal(current.status, 1);
      assert.match(current.stderr.trimEnd(), message);
      assert.equal(current.stdout, "all other play pages up to date\n");
      fs.appendFileSync(path.join(dir, "docs", "play", "mines.html"), "<!-- edited by hand -->\n");
      fs.rmSync(path.join(dir, "games", name), { recursive: true });
      fs.rmSync(path.join(dir, "docs", "play", name + ".html"));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle --check handles null ports, non-string play, and missing play files without crashing", () => {
  const dir = copyRepo();
  try {
    const mines = fs.readFileSync(path.join(dir, "docs", "play", "mines.html"), "utf8");
    fs.appendFileSync(path.join(dir, "docs", "play", "mines.html"), "<!-- edited by hand -->\n");

    for (const [name, body, message] of [
      [
        "zz-null",
        '{"ports":{"web":null}}',
        /^games\/zz-null\/game\.json: the web port is not an object$/,
      ],
      [
        "zz-arr",
        '{"ports":{"web":{"cmd":["node","ports/web/run.mjs"],"play":["ports/web/index.html"]}}}',
        /^games\/zz-arr\/game\.json: the web port's "play" is not a path such as "ports\/web\/index\.html"$/,
      ],
      [
        "zz-miss",
        '{"ports":{"web":{"cmd":["node","ports/web/run.mjs"],"play":"ports/web/index.htm"}}}',
        /^games\/zz-miss\/game\.json: the web port's "play" file ports\/web\/index\.htm does not exist$/,
      ],
    ]) {
      fs.mkdirSync(path.join(dir, "games", name));
      fs.writeFileSync(path.join(dir, "games", name, "game.json"), body);
      fs.writeFileSync(path.join(dir, "docs", "play", name + ".html"), "<!-- built before play broke -->\n");
      const r = check(dir);
      assert.equal(r.status, 1);
      assert.match(r.stderr.trimEnd(), message);
      assert.equal(r.stdout, "stale docs/play/mines.html\nrun: node scripts/bundle.mjs to rebuild\n");
      fs.writeFileSync(path.join(dir, "docs", "play", "mines.html"), mines);
      const current = check(dir);
      assert.equal(current.status, 1);
      assert.match(current.stderr.trimEnd(), message);
      assert.equal(current.stdout, "all other play pages up to date\n");
      fs.appendFileSync(path.join(dir, "docs", "play", "mines.html"), "<!-- edited by hand -->\n");
      fs.rmSync(path.join(dir, "games", name), { recursive: true });
      fs.rmSync(path.join(dir, "docs", "play", name + ".html"));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle --check passes with a game that has no web port and no play page", () => {
  const dir = copyRepo();
  try {
    fs.mkdirSync(path.join(dir, "games", "wip"));
    fs.writeFileSync(path.join(dir, "games", "wip", "game.json"), JSON.stringify({ ports: { godot: { cmd: ["godot"] } } }));
    const r = check(dir);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.equal(r.stdout, "all play pages up to date\n");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundle --check names a play page no game owns, exits 1 and deletes nothing", () => {
  const dir = copyRepo();
  try {
    const ghost = path.join(dir, "docs", "play", "ghost.html");
    fs.writeFileSync(ghost, "<!-- a removed game -->\n");
    fs.mkdirSync(path.join(dir, "games", "wip"));
    fs.writeFileSync(path.join(dir, "games", "wip", "game.json"), JSON.stringify({ ports: { godot: { cmd: ["godot"] } } }));
    fs.writeFileSync(path.join(dir, "docs", "play", "wip.html"), "<!-- a game that dropped play -->\n");
    const r = check(dir);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "orphan docs/play/ghost.html\norphan docs/play/wip.html\nno game builds these pages: delete them\n");
    assert.equal(fs.existsSync(ghost), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
