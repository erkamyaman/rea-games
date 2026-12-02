// Run with: npm test
// Every recorder writes through lib/stage.mjs: a re-recording replaces the old cases (packed or not, and the ones the
// recorder no longer makes) and is byte-identical to the committed recording.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { loadPlaywright } from "../lib/playwright.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const games = fs.readdirSync(path.join(root, "games")).filter((g) => fs.existsSync(path.join(root, "games", g, "record.mjs")));

const committed = (g, name) => {
  const base = path.join(root, "games", g, "cases", name);
  return fs.existsSync(`${base}.json`) ? fs.readFileSync(`${base}.json`, "utf8") : zlib.gunzipSync(fs.readFileSync(`${base}.json.gz`)).toString("utf8");
};

// a dir with packed old copies of two cases and one case the recorder no longer makes
function oldRecording(g, names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rea-games-${g}-record-`));
  const cd = path.join(dir, "cases");
  fs.mkdirSync(cd);
  for (const n of names) fs.writeFileSync(path.join(cd, `${n}.json.gz`), zlib.gzipSync(`{"stale":"${n}"}`));
  fs.writeFileSync(path.join(cd, "dropped-case.json"), "{}");
  fs.writeFileSync(path.join(cd, "dropped-packed.json.gz"), zlib.gzipSync("{}"));
  return { dir, cd, list: () => fs.readdirSync(cd).sort() };
}

function chromiumHere() {
  try { return fs.existsSync(loadPlaywright().chromium.executablePath()); } catch { return false; }
}

test("every recorder writes through lib/stage.mjs and never straight into cases/", () => {
  assert.ok(games.includes("dino") && games.includes("2048"));
  for (const g of games) {
    const src = fs.readFileSync(path.join(root, "games", g, "record.mjs"), "utf8");
    assert.match(src, /from "\.\.\/\.\.\/lib\/stage\.mjs"/, g);
    assert.doesNotMatch(src, /writeFileSync\(\s*path\.join\(outDir/, g);
  }
});

test("2048: re-recording replaces packed and dropped cases and reproduces the committed bytes", async () => {
  const { record, buildCases } = await import("../games/2048/record.mjs");
  const names = buildCases().map((c) => c.name);
  const t = oldRecording("2048", [names[0], names[1]]);
  try {
    const res = await record({ dir: t.dir });
    assert.equal(res.cases, names.length);
    assert.deepEqual(t.list(), names.map((n) => `${n}.json`).sort());
    for (const n of [names[0], names[7], names.at(-1)]) assert.equal(fs.readFileSync(path.join(t.cd, `${n}.json`), "utf8"), committed("2048", n), n);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

// one small case per browser game
const small = {
  blocks: "idle-wait-16ms", bricks: "idle-menu", "canvas-bird": "click-at-load-60fps", "cruel-mines": "win-8x8",
  mines: "edges-and-screens", paddles: "idle-menu", rocks: "idle-title", snake: "idle-welcome",
};
for (const [g, name] of Object.entries(small)) {
  test(`${g}: recording one case replaces only that case, packed copy included, with the committed bytes`, { skip: !chromiumHere() && "Playwright is not installed here" }, async () => {
    const { record } = await import(`../games/${g}/record.mjs`);
    const t = oldRecording(g, [name, "bystander"]);
    try {
      const res = await record({ only: [name], dir: t.dir });
      assert.equal(res.cases, 1);
      assert.deepEqual(t.list(), ["bystander.json.gz", "dropped-case.json", "dropped-packed.json.gz", `${name}.json`].sort());
      assert.equal(fs.readFileSync(path.join(t.cd, `${name}.json`), "utf8"), committed(g, name));
    } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
  });
}
