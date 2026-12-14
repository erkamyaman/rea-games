// Run with: npm test
// apps/capacitor/scripts/sync-web.mjs fills the Capacitor web directory from docs/play without editing the pages.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GAMES, syncWeb } from "../apps/capacitor/scripts/sync-web.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = path.join(root, "apps", "capacitor");
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rea-capacitor-")));

test("each game is copied byte for byte from docs/play", () => {
  const out = tmp();
  try {
    syncWeb({ outDir: out });
    for (const g of GAMES) {
      const copy = fs.readFileSync(path.join(out, "play", `${g.id}.html`));
      assert.ok(copy.equals(fs.readFileSync(path.join(root, "docs", "play", `${g.id}.html`))), `${g.id}.html differs from docs/play`);
    }
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("the start page links every game and leaves no placeholder", () => {
  const out = tmp();
  try {
    syncWeb({ outDir: out });
    const page = fs.readFileSync(path.join(out, "index.html"), "utf8");
    assert.ok(!page.includes("<!-- games -->"));
    const links = [...page.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(links, GAMES.map((g) => `play/${g.id}.html`));
    for (const l of links) assert.ok(fs.existsSync(path.join(out, l)), `${l} is not in www`);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("www/play contains exactly the configured game pages", () => {
  const out = tmp();
  try {
    syncWeb({ outDir: out });
    const copied = fs.readdirSync(path.join(out, "play")).sort();
    const expected = GAMES.map((g) => `${g.id}.html`).sort();
    assert.deepEqual(copied, expected);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("a stale www/ is emptied first", () => {
  const out = tmp();
  try {
    fs.writeFileSync(path.join(out, "old.html"), "left over");
    syncWeb({ outDir: out });
    assert.ok(!fs.existsSync(path.join(out, "old.html")));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("a missing play page stops the sync and says how to build it", () => {
  const out = tmp();
  const play = tmp();
  try {
    assert.throws(() => syncWeb({ playDir: play, outDir: out }), /docs\/play\/2048\.html is missing.*bundle\.mjs/);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
    fs.rmSync(play, { recursive: true, force: true });
  }
});

test("a missing games placeholder stops the sync without clearing outDir", () => {
  const out = tmp();
  const src = tmp();
  try {
    const sentinel = path.join(out, "keep.txt");
    fs.writeFileSync(sentinel, "keep");
    fs.writeFileSync(path.join(src, "index.html"), "<!doctype html><html><body></body></html>");
    assert.throws(
      () => syncWeb({ srcDir: src, outDir: out }),
      { message: "src/index.html has no <!-- games --> line for the game links" },
    );
    assert.equal(fs.readFileSync(sentinel, "utf8"), "keep");
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
    fs.rmSync(src, { recursive: true, force: true });
  }
});

test("running sync-web.mjs as a script prints one error line with no stack trace", () => {
  const dir = tmp();
  try {
    const script = path.join(dir, "apps", "capacitor", "scripts", "sync-web.mjs");
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.copyFileSync(path.join(app, "scripts", "sync-web.mjs"), script);
    fs.mkdirSync(path.join(dir, "docs", "play"), { recursive: true });
    const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 1);
    const lines = r.stderr.trim().split("\n");
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^sync-web: docs\/play\/2048\.html is missing/);
    assert.ok(!r.stderr.includes("at "));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("every game offered is a game with a play page, and the config reads www", () => {
  const games = fs.readdirSync(path.join(root, "games"));
  for (const g of GAMES) assert.ok(games.includes(g.id), `${g.id} is not a game`);
  const cfg = JSON.parse(fs.readFileSync(path.join(app, "capacitor.config.json"), "utf8"));
  assert.equal(cfg.webDir, "www");
});
