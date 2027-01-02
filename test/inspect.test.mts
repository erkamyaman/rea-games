// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectGame, formatInspectReport } from "../lib/inspect.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("inspectGame extracts state schema, bounds, RNG telemetry, and original hotspots for 2048", () => {
  const report = inspectGame(root, "2048");
  assert.equal(report.game, "2048");
  assert.equal(report.cases, 19);
  assert.equal(report.totalInputs, 24044);
  assert.equal(report.tape.usesRng, true);
  assert.ok(report.tape.totalDraws > 0);
  assert.ok(report.stateSchema.score);
  assert.equal(report.stateSchema.score.min, 0);
  assert.ok((report.stateSchema.score.max ?? 0) > 1000);
  assert.ok(report.originalHotspots.files > 0);
  assert.ok(report.originalHotspots.randomCalls.length > 0);

  const text = formatInspectReport(report);
  assert.match(text, /# 2048: reverse-engineering dossier/);
  assert.match(text, /## State schema & observed bounds/);
});

test("inspectGame counts a peak that lasts one frame, and every object of a list", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-inspect-"));
  try {
    const game = path.join(dir, "games/demo");
    fs.mkdirSync(path.join(game, "cases"), { recursive: true });
    fs.writeFileSync(path.join(game, "game.json"), JSON.stringify({ ports: {} }));
    const trace = Array.from({ length: 1001 }, () => ({ y: 0, rocks: [{ x: 1 }, { x: 2 }] }));
    trace[501].y = 93;
    trace[501].rocks[1].x = 780;
    const inputs = Array.from({ length: 1000 }, () => ({ dt: 16 }));
    inputs[501].dt = 499;
    fs.writeFileSync(path.join(game, "cases/peak.json"), JSON.stringify({ tape: [], inputs, trace }));

    const report = inspectGame(dir, "demo");
    assert.equal(report.stateSchema.y.max, 93);
    assert.equal(report.stateSchema["rocks[].x"].max, 780);
    assert.equal(report.inputs.dtMax, 499);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("inspectGame bounds the values inside plain and nested arrays, not only their lengths", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-inspect-"));
  try {
    const game = path.join(dir, "games/demo");
    fs.mkdirSync(path.join(game, "cases"), { recursive: true });
    fs.writeFileSync(path.join(game, "game.json"), JSON.stringify({ ports: {} }));
    const trace = [
      { grid: [[2, 4], [8, 0]], mixed: [99, [1, 2]], speeds: [1, 3] },
      { grid: [[2048, 0], [0, 0]], speeds: [9] },
    ];
    fs.writeFileSync(path.join(game, "cases/grid.json"), JSON.stringify({ tape: [], inputs: [], trace }));

    const report = inspectGame(dir, "demo");
    assert.equal(report.stateSchema["mixed[]"].min, 99);
    assert.equal(report.stateSchema["mixed[]"].maxLength, 2);
    assert.equal(report.stateSchema["grid[][]"].min, 0);
    assert.equal(report.stateSchema["grid[][]"].max, 2048);
    assert.equal(report.stateSchema["speeds[]"].min, 1);
    assert.equal(report.stateSchema["speeds[]"].max, 9);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI rea-games inspect validates arguments and outputs markdown and JSON", () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(root, "bin/rea-games.mjs"), ...args], { encoding: "utf8" });

  const noGame = run("inspect");
  assert.equal(noGame.status, 2);
  assert.match(noGame.stderr, /^usage: rea-games inspect <game>/);

  const md = run("inspect", "2048");
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /# 2048: reverse-engineering dossier/);

  const js = run("inspect", "2048", "--json");
  assert.equal(js.status, 0, js.stderr);
  const parsed = JSON.parse(js.stdout);
  assert.equal(parsed.game, "2048");
  assert.equal(parsed.cases, 19);
});
