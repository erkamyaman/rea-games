// Run with: npm test
// Recorders accept case names through record({ only }). Empty and unknown selections must fail before recording. Only Snake and Rocks
// also accept case names when run directly as scripts.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pickCases } from "../lib/stage.mjs";
import { record as recordBlocks } from "../games/blocks/record.mjs";
import { record as recordBricks } from "../games/bricks/record.mjs";
import { record as recordCanvasBird } from "../games/canvas-bird/record.mjs";
import { record as recordCruelMines } from "../games/cruel-mines/record.mjs";
import { record as recordMines } from "../games/mines/record.mjs";
import { record as recordPaddles } from "../games/paddles/record.mjs";
import { record as recordSnake } from "../games/snake/record.mjs";
import { record as recordRocks } from "../games/rocks/record.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-unknown-case-"));

test("pickCases keeps every case without names, and only the named ones with names", () => {
  const all = [{ name: "a" }, { name: "b" }, { name: "c" }];
  assert.equal(pickCases(all, undefined), all);
  assert.deepEqual(pickCases(all, ["c", "a"]), [{ name: "a" }, { name: "c" }]);
});

test("pickCases names every unknown case and the cases there are", () => {
  const all = [{ name: "win-tiny" }, { name: "win-rush" }];
  assert.throws(() => pickCases(all, ["win-tinny"]), { code: "ENOCASE", message: 'no case "win-tinny" (cases: win-tiny, win-rush)' });
  assert.throws(() => pickCases(all, ["win-tiny", "x", "y"]), { message: 'no case "x", "y" (cases: win-tiny, win-rush)' });
});

test("pickCases rejects an explicitly empty list instead of silently picking nothing", () => {
  const all = [{ name: "a" }, { name: "b" }];
  assert.throws(() => pickCases(all, []), { code: "ENOCASE", message: "no cases requested (cases: a, b)" });
});

const scriptRecorders = [["snake", recordSnake, "win-tinny"], ["rocks", recordRocks, "pilot-60fs"]];
const recorders = [
  ...scriptRecorders,
  ["blocks", recordBlocks, "win-tinny"],
  ["bricks", recordBricks, "win-tinny"],
  ["canvas-bird", recordCanvasBird, "win-tinny"],
  ["cruel-mines", recordCruelMines, "win-tinny"],
  ["mines", recordMines, "win-tinny"],
  ["paddles", recordPaddles, "win-tinny"],
];

for (const [game, record, bad] of recorders) {
  test(`${game}: record() with an empty case list rejects before creating a cases folder`, async () => {
    const dir = tmp();
    try {
      await assert.rejects(record({ only: [], dir }), { code: "ENOCASE", message: /^no cases requested \(cases: / });
      assert.deepEqual(fs.readdirSync(dir), []);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test(`${game}: record() with a name that is no case throws before recording and leaves the folder alone`, async () => {
    const dir = tmp();
    try {
      await assert.rejects(record({ only: [bad], dir }), (e) => {
        assert.equal(e.code, "ENOCASE");
        assert.ok(e.message.startsWith(`no case "${bad}" (cases: `), e.message);
        return true;
      });
      await assert.rejects(record({ only: ["no-such-case"], dir }), /no case "no-such-case" \(cases: /);
      assert.deepEqual(fs.readdirSync(dir), []);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

for (const [game, , bad] of scriptRecorders) {
  test(`${game}: run as a script, an unknown case is one line on stderr and a non-zero exit`, () => {
    const before = fs.readdirSync(path.join(root, "games", game, "cases")).sort();
    const r = spawnSync(process.execPath, [path.join(root, "games", game, "record.mjs"), bad], { encoding: "utf8" });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, "");
    const lines = r.stderr.trimEnd().split(/\r?\n/);
    assert.equal(lines.length, 1, r.stderr);
    assert.ok(lines[0].startsWith(`no case "${bad}" (cases: `) && lines[0].endsWith(")"), r.stderr);
    assert.deepEqual(fs.readdirSync(path.join(root, "games", game, "cases")).sort(), before);
  });
}
