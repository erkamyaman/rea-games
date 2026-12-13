// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { scaffold } from "../lib/scaffold.mjs";

// An empty repo root, like makeRoot in test/verify.test.mjs.
function makeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-scaffold-"));
}

test("rejects names that are not lowercase letters, digits and dashes", () => {
  const root = makeRoot();
  try {
    for (const [name, suggestion] of [["My_Game", "my-game"], ["space invaders", "space-invaders"], ["-x", "x"], ["__Tetris  2!", "tetris-2"]]) {
      assert.throws(() => scaffold(root, name), { message: `${JSON.stringify(name)} is not a game name: use lowercase letters, digits and dashes, such as ${suggestion}` }, name);
    }
    // Nothing usable left, or only the reserved name: no suggestion.
    for (const name of ["___", "", "ALL", "-all-"]) {
      assert.throws(() => scaffold(root, name), { message: `${JSON.stringify(name)} is not a game name: use lowercase letters, digits and dashes` }, name);
    }
    assert.ok(!fs.existsSync(path.join(root, "games")), "a rejected name writes nothing");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("refuses the name all, which verify and pack read as every game", () => {
  const root = makeRoot();
  try {
    assert.throws(() => scaffold(root, "all"), /^Error: "all" is reserved/);
    assert.ok(!fs.existsSync(path.join(root, "games")), "a rejected name writes nothing");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("refuses a game folder that already exists", () => {
  const root = makeRoot();
  try {
    scaffold(root, "demo");
    assert.throws(() => scaffold(root, "demo"), /games\/demo already exists/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("writes a game.json whose name and web port point at files that exist", () => {
  const root = makeRoot();
  try {
    const dir = scaffold(root, "demo");
    assert.equal(dir, path.join(root, "games", "demo"));

    const meta = JSON.parse(fs.readFileSync(path.join(dir, "game.json"), "utf8"));
    assert.equal(meta.name, "demo");

    const web = meta.ports.web;
    assert.equal(web.cmd[0], "node");
    assert.ok(fs.existsSync(path.join(dir, web.cmd[1])), `${web.cmd[1]} exists`);
    assert.ok(fs.existsSync(path.join(dir, web.play)), `${web.play} exists`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("scaffolded run.mjs decodes multi-byte UTF-8 characters split across chunks", () => {
  const root = makeRoot();
  try {
    const dir = scaffold(root, "demo");
    const runner = path.join(dir, "ports/web/run.mjs");
    fs.appendFileSync(runner, "\nconsole.error(JSON.stringify(c.name.slice(-3)));\n");
    const prefix = '{"tape":[],"inputs":[],"name":"';
    const input = prefix + "a".repeat(65535 - prefix.length) + 'ééé"}';
    const r = spawnSync(process.execPath, [runner], { input, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr.trim(), '"ééé"');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the play page has the shared nav and head tags of the shipped pages (issue #155)", () => {
  const root = makeRoot();
  try {
    const dir = scaffold(root, "demo");
    const html = fs.readFileSync(path.join(dir, "ports/web/index.html"), "utf8");
    const navs = [...html.matchAll(/<nav class="site"[^>]*>([\s\S]*?)<\/nav>/g)];
    assert.equal(navs.length, 1);
    const links = [...navs[0][1].matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(links, [["../index.html", "&larr; All games"], ["https://github.com/erkamyaman/rea-games", "rea-games on GitHub"]]);
    assert.match(html, /nav\.site a:focus-visible \{ ?outline: ?2px solid/);
    assert.match(html, /<title>demo · rea-games<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]+"/);
    assert.match(html, /<meta property="og:title" content="demo · rea-games"/);
    assert.match(html, /<meta property="og:description" content="[^"]+"/);
    assert.match(html, /<meta property="og:image" content="https:\/\/erkamyaman\.github\.io\/rea-games\/assets\/social-preview\.png"/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CONTRIBUTING.md step 2 names every file written by scaffold()", () => {
  const root = makeRoot();
  try {
    const dir = scaffold(root, "demo");
    const step2 = fs.readFileSync(new URL("../CONTRIBUTING.md", import.meta.url), "utf8")
      .split("\n")
      .find((l) => l.startsWith("2. Scaffold it:"));
    assert.ok(step2, "step 2 not found in CONTRIBUTING.md");
    const walk = (d, rel = "") => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = rel ? `${rel}/${e.name}` : e.name;
      return e.isDirectory() ? walk(path.join(d, e.name), p) : [p];
    });
    for (const f of walk(dir)) {
      assert.ok(step2.includes(`games/<game>/${f}`), `CONTRIBUTING.md step 2 is missing games/<game>/${f}`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("non-string game names are rejected without suggesting \"null\" or \"undefined\"", () => {
  const root = makeRoot();
  try {
    for (const bad of [null, undefined, 123]) {
      assert.throws(() => scaffold(root, bad), (e) => /is not a game name/.test(e.message) && !e.message.includes("such as"));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
