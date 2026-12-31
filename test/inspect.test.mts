// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
