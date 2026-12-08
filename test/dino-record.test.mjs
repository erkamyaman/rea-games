import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import * as dinoRecord from "../games/dino/record.mjs";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-dino-record-"));

function makeCase(name, seed = 1) {
  return {
    game: "dino",
    name,
    seed,
    inputs: [{ dt: 16.667, jump: true }],
    tape: [0.25],
    trace: [{ frame: 0 }, { frame: 1 }],
  };
}

function makeFakeOpen(override) {
  return async ({ seed, visualSeed }) => {
    let i = 0;
    const base = override ? override({ seed, visualSeed }) : null;
    return {
      async initial() { return base?.trace?.[0] ?? { frame: 0 }; },
      async step() { i++; return { state: base?.trace?.[i] ?? { frame: i } }; },
      async tape() { return base?.tape ?? [0.25]; },
      async close() {},
    };
  };
}

test("loadCases reads the packed .json.gz cases in games/dino/cases", () => {
  const cases = dinoRecord.loadCases();
  assert.ok(cases.length > 0, `expected packed dino cases to be loaded, got ${cases.length}`);
  assert.ok(cases.every((c) => c.game === "dino" && Array.isArray(c.inputs) && Array.isArray(c.trace)));
});

test("loadCases reads both .json and .json.gz and returns empty for missing cases dir", () => {
  const root = tempRoot();
  try {
    assert.deepEqual(dinoRecord.loadCases(root), []);
    const cd = path.join(root, "cases");
    fs.mkdirSync(cd, { recursive: true });
    const a = makeCase("plain-case", 1);
    const b = makeCase("packed-case", 2);
    fs.writeFileSync(path.join(cd, "a.json"), JSON.stringify(a));
    fs.writeFileSync(path.join(cd, "b.json.gz"), zlib.gzipSync(JSON.stringify(b)));
    assert.deepEqual(dinoRecord.loadCases(root), [a, b]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("checkVisualIndependence throws when no cases exist", async () => {
  const root = tempRoot();
  try {
    fs.mkdirSync(path.join(root, "cases"), { recursive: true });
    await assert.rejects(
      () => dinoRecord.checkVisualIndependence(() => {}, { dir: root, open: makeFakeOpen() }),
      /no recorded cases.*rea-games record dino/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("checkVisualIndependence checks packed cases and reports checked count and diffs", async () => {
  const root = tempRoot();
  try {
    const cd = path.join(root, "cases");
    fs.mkdirSync(cd, { recursive: true });
    fs.writeFileSync(path.join(cd, "a.json.gz"), zlib.gzipSync(JSON.stringify(makeCase("a", 1))));
    fs.writeFileSync(path.join(cd, "b.json"), JSON.stringify(makeCase("b", 2)));

    const logs = [];
    const ok = await dinoRecord.checkVisualIndependence((line) => logs.push(line), {
      dir: root,
      open: makeFakeOpen(),
    });
    assert.deepEqual(ok, { checked: 2, bad: 0 });
    assert.equal(
      dinoRecord.formatVisualSummary(ok),
      "all traces identical with other visual seeds (2 cases checked)",
    );
    assert.equal(logs.length, 2);

    const diffLogs = [];
    const bad = await dinoRecord.checkVisualIndependence((line) => diffLogs.push(line), {
      dir: root,
      open: makeFakeOpen(({ visualSeed }) => (visualSeed === 1 ? { trace: [{ frame: 0 }, { frame: 99 }] } : null)),
    });
    assert.deepEqual(bad, { checked: 2, bad: 2 });
    assert.equal(
      dinoRecord.formatVisualSummary(bad),
      "2 traces changed with the visual seed (2 cases checked)",
    );
    assert.ok(diffLogs.some((l) => l.includes("DIFF a visualSeed 1")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("node games/dino/record.mjs --visual exits 1 with a clear message when no cases exist", () => {
  const root = tempRoot();
  try {
    fs.cpSync(path.join(repoRoot, "lib"), path.join(root, "lib"), { recursive: true });
    const dinoDir = path.join(root, "games", "dino");
    fs.mkdirSync(path.join(dinoDir, "cases"), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, "games", "dino", "record.mjs"), path.join(dinoDir, "record.mjs"));
    fs.copyFileSync(path.join(repoRoot, "games", "dino", "driver.mjs"), path.join(dinoDir, "driver.mjs"));

    const run = spawnSync(process.execPath, [path.join(dinoDir, "record.mjs"), "--visual"], {
      encoding: "utf8",
    });
    assert.equal(run.status, 1, `expected exit 1, got ${run.status} (stdout: ${run.stdout}, stderr: ${run.stderr})`);
    assert.match(run.stderr, /no recorded cases.*rea-games record dino/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("record removes stale packed .json.gz copies after a successful run so loadCases does not double-count", async () => {
  const root = tempRoot();
  try {
    const cd = path.join(root, "cases");
    fs.mkdirSync(cd, { recursive: true });
    fs.writeFileSync(path.join(cd, "a.json.gz"), zlib.gzipSync(JSON.stringify(makeCase("a", 1))));
    fs.writeFileSync(path.join(cd, "old.json.gz"), zlib.gzipSync(JSON.stringify(makeCase("old", 9))));

    await assert.rejects(
      () => dinoRecord.record({
        dir: root,
        specs: [{ name: "a" }, { name: "b" }],
        run: async (spec) => {
          if (spec.name === "b") throw new Error("boom");
          return makeCase(spec.name, 1);
        },
      }),
      /boom/,
    );
    assert.deepEqual(fs.readdirSync(cd).sort(), ["a.json.gz", "old.json.gz"]);
    assert.equal(dinoRecord.loadCases(root).length, 2);

    const res = await dinoRecord.record({
      dir: root,
      specs: [{ name: "a" }, { name: "b" }],
      run: async (spec) => makeCase(spec.name, spec.name === "a" ? 1 : 2),
    });
    assert.deepEqual(res, { cases: 2, inputs: 2 });
    assert.deepEqual(fs.readdirSync(cd).sort(), ["a.json", "b.json"]);
    assert.equal(dinoRecord.loadCases(root).length, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("record that fails while moving the new cases in keeps the old cases and the new recording", async () => {
  const root = tempRoot();
  const real = fs.renameSync;
  try {
    const cd = path.join(root, "cases");
    fs.mkdirSync(cd, { recursive: true });
    fs.writeFileSync(path.join(cd, "a.json.gz"), zlib.gzipSync(JSON.stringify(makeCase("a", 1))));
    fs.writeFileSync(path.join(cd, "b.json.gz"), zlib.gzipSync(JSON.stringify(makeCase("b", 1))));
    fs.renameSync = (from, to) => {
      if (path.basename(to) === "b.json" && path.dirname(to) === cd) throw new Error("EBUSY: b.json is locked");
      return real(from, to);
    };
    await assert.rejects(
      () => dinoRecord.record({ dir: root, specs: [{ name: "a" }, { name: "b" }], run: async (spec) => makeCase(spec.name, 2) }),
      /EBUSY/,
    );
    fs.renameSync = real;
    assert.deepEqual(fs.readdirSync(cd).filter((f) => !f.startsWith(".")).sort(), ["a.json.gz", "b.json.gz"]);
    const [stage] = fs.readdirSync(cd).filter((f) => f.startsWith(".record-"));
    assert.deepEqual(fs.readdirSync(path.join(cd, stage)).filter((f) => f.endsWith(".json")).sort(), ["a.json", "b.json"]);
    assert.equal(dinoRecord.loadCases(root).length, 2);
  } finally {
    fs.renameSync = real;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// a trace state with the fields coverage() reads; the dino is jumping and past the minimum height
const jumpState = (jumpVelocity) => ({
  obstacles: [],
  crashed: false,
  currentSpeed: 6,
  score: 0,
  tRex: { jumping: true, ducking: false, speedDrop: false, jumpVelocity, reachedMinHeight: true },
});

test("coverage counts a release while the dino still rises fast as a short jump", () => {
  const cases = [{ inputs: [{ dt: 16.667, jumpUp: true }], trace: [jumpState(-10), jumpState(-9.4)] }];
  const cov = dinoRecord.coverage(cases);
  assert.equal(cov.jumpsShort, 1);
});

test("coverage does not count a release while the dino is falling as a short jump", () => {
  const cases = [{ inputs: [{ dt: 16.667, jumpUp: true }], trace: [jumpState(1), jumpState(1.6)] }];
  const cov = dinoRecord.coverage(cases);
  assert.equal(cov.jumpsShort, 0);
});

test("coverage does not count a frame without a key release as a short jump", () => {
  const cases = [{ inputs: [{ dt: 16.667 }], trace: [jumpState(-10), jumpState(-9.4)] }];
  const cov = dinoRecord.coverage(cases);
  assert.equal(cov.jumpsShort, 0);
});
