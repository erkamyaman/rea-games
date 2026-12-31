// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverMutants, runMutate } from "../lib/mutate.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("discoverMutants finds meaningful mutation sites in 2048 web logic", () => {
  const mutants = discoverMutants(root, "2048", "web", 3);
  assert.equal(mutants.length, 3);
  for (const m of mutants) {
    assert.ok(m.file.startsWith("games/2048/ports/web/"));
    assert.notEqual(m.original, m.mutated);
  }
});

test("runMutate kills mutants on 2048 / web and always restores source files cleanly", () => {
  const logicPath = path.join(root, "games/2048/ports/web/game.mjs");
  const before = fs.existsSync(logicPath) ? fs.readFileSync(logicPath, "utf8") : null;
  const logs: string[] = [];
  const res = runMutate({ root, game: "2048", port: "web", count: 3, log: (l) => logs.push(l) });
  assert.equal(res.totalCases, 19);
  assert.equal(res.outcomes.length, 3);
  assert.ok(res.killed >= 2, `expected at least 2/3 mutants killed, got ${res.killed}`);
  if (before !== null) {
    assert.equal(fs.readFileSync(logicPath, "utf8"), before, "mutated file must be restored byte-for-byte");
  }
});

test("CLI rea-games mutate validates arguments and runs cleanly on 2048", () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(root, "bin/rea-games.mjs"), ...args], { encoding: "utf8" });

  const noGame = run("mutate");
  assert.equal(noGame.status, 2);
  assert.match(noGame.stderr, /^usage: rea-games mutate <game>/);

  const badCount = run("mutate", "2048", "--count", "0");
  assert.equal(badCount.status, 2);
  assert.match(badCount.stderr, /--count must be a positive integer/);

  const ok = run("mutate", "2048", "--port", "web", "--count", "3");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /mutation summary: \d+\/3 mutants killed/);
});
