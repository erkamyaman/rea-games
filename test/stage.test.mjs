// Run with: npm test
// lib/stage.mjs: a recording replaces the cases folder as a whole or not at all.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stageCases, sweepStages } from "../lib/stage.mjs";

const stageUrl = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lib", "stage.mjs")).href;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempCases(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-stage-"));
  const cd = path.join(root, "cases");
  fs.mkdirSync(cd);
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(cd, f), f.endsWith(".gz") ? zlib.gzipSync(text) : text);
  return { root, cd, list: () => fs.readdirSync(cd).sort(), read: (f) => fs.readFileSync(path.join(cd, f), "utf8") };
}
const done = (t) => fs.rmSync(t.root, { recursive: true, force: true });

test("a full recording replaces every old case, packed or not, and leaves no stage folder", async () => {
  const t = tempCases({ "a.json.gz": "old a", "b.json": "old b", "dropped.json": "gone", "dropped-too.json.gz": "gone" });
  try {
    const out = await stageCases(t.cd, async (write) => { write("a.json", "new a"); write("b.json", "new b"); return 7; });
    assert.equal(out, 7);
    assert.deepEqual(t.list(), ["a.json", "b.json"]);
    assert.equal(t.read("a.json"), "new a");
  } finally { done(t); }
});

test("a recording that throws part way leaves the old cases untouched and no stage folder", async () => {
  const t = tempCases({ "a.json.gz": "old a", "b.json.gz": "old b" });
  try {
    await assert.rejects(stageCases(t.cd, async (write) => { write("a.json", "new a"); throw new Error("case 2 broke"); }), /case 2 broke/);
    assert.deepEqual(t.list(), ["a.json.gz", "b.json.gz"]);
  } finally { done(t); }
});

test("a recording of no case does not wipe the folder", async () => {
  const t = tempCases({ "a.json.gz": "old a" });
  try {
    await assert.rejects(stageCases(t.cd, async () => {}), /nothing was recorded/);
    assert.deepEqual(t.list(), ["a.json.gz"]);
    await stageCases(t.cd, async () => {}, { partial: true });
    assert.deepEqual(t.list(), ["a.json.gz"]);
  } finally { done(t); }
});

test("a partial recording replaces only the cases it wrote, including their packed copies", async () => {
  const t = tempCases({ "a.json.gz": "old a", "b.json": "old b", "c.json.gz": "old c" });
  try {
    await stageCases(t.cd, async (write) => { write("a.json", "new a"); write("b.json", "new b"); }, { partial: true });
    assert.deepEqual(t.list(), ["a.json", "b.json", "c.json.gz"]);
    assert.equal(t.read("b.json"), "new b");
  } finally { done(t); }
});

test("writing a non-string case rejects with the case name and leaves old cases untouched", async () => {
  const t = tempCases({ "a.json": "old a" });
  try {
    await assert.rejects(
      stageCases(t.cd, async (write) => {
        write("b.json", "{}");
        write("one.json", { ok: true });
      }),
      (e) => {
        assert.match(e.message, /one\.json/);
        assert.match(e.message, /JSON\.stringify/);
        return true;
      }
    );
    assert.deepEqual(t.list(), ["a.json"]);
    assert.equal(t.read("a.json"), "old a");
  } finally { done(t); }
});

test("only case file names inside the folder are accepted", async () => {
  const t = tempCases({ "a.json": "old a" });
  try {
    for (const bad of ["../x.json", "sub/x.json", "x.txt", "x.json.gz", ".json", ".hidden.json"]) {
      await assert.rejects(stageCases(t.cd, async (write) => { write(bad, "x"); }), /not a case file name/, bad);
    }
    assert.deepEqual(t.list(), ["a.json"]);
    assert.equal(t.read("a.json"), "old a");
  } finally { done(t); }
});

test("a failed .kept rename reports the actual stage and preserves the swap error", async () => {
  const t = tempCases({ "a.json": "old a", "b.json": "old b" });
  const real = fs.renameSync;
  const locked = new Error("EBUSY: file is locked");
  fs.renameSync = (from, to) => {
    if (path.basename(to).startsWith(".kept-")) throw new Error("EPERM: rename denied");
    if (to === path.join(t.cd, "b.json") && path.basename(path.dirname(from)).startsWith(".record-")) throw locked;
    return real(from, to);
  };
  try {
    await assert.rejects(
      stageCases(t.cd, async (write) => { write("a.json", "new a"); write("b.json", "new b"); }),
      (err) => {
        assert.equal(err.cause, locked);
        assert.match(err.message, /^EBUSY: file is locked/);
        assert.match(err.message, /old cases are back in place/);
        assert.match(err.message, /EPERM: rename denied/);
        assert.match(err.message, /move it out before the next record, which may delete it/);
        const stage = t.list().find((name) => name.startsWith(".record-"));
        assert.ok(stage && err.message.includes(path.join(t.cd, stage)), err.message);
        assert.equal(t.read(path.join(stage, "a.json")), "new a");
        assert.equal(t.read(path.join(stage, "b.json")), "new b");
        return true;
      },
    );
    assert.equal(t.read("a.json"), "old a");
    assert.equal(t.read("b.json"), "old b");
  } finally { fs.renameSync = real; done(t); }
});

test("a failed restore preserves the swap error and leaves a recoverable stage", async () => {
  const t = tempCases({ "a.json": "old a", "b.json": "old b" });
  const real = fs.renameSync;
  const locked = new Error("EBUSY: file is locked");
  fs.renameSync = (from, to) => {
    if (path.basename(path.dirname(from)) === ".old") throw new Error("EPERM: rename denied");
    if (to === path.join(t.cd, "b.json") && path.basename(path.dirname(from)).startsWith(".record-")) throw locked;
    return real(from, to);
  };
  try {
    await assert.rejects(
      stageCases(t.cd, async (write) => { write("a.json", "new a"); write("b.json", "new b"); }),
      (err) => {
        assert.equal(err.cause, locked);
        assert.match(err.message, /^EBUSY: file is locked/);
        assert.match(err.message, /old cases could not all be put back/);
        assert.match(err.message, /EPERM: rename denied$/);
        const stage = t.list().find((name) => name.startsWith(".record-"));
        assert.ok(stage && err.message.includes(path.join(t.cd, stage)), err.message);
        assert.equal(t.list().some((name) => name.startsWith(".kept-")), false);
        assert.equal(t.read(path.join(stage, ".old", "a.json")), "old a");
        assert.equal(t.read(path.join(stage, ".old", "b.json")), "old b");
        assert.equal(t.read(path.join(stage, "a.json")), "new a");
        assert.equal(t.read(path.join(stage, "b.json")), "new b");
        const commit = JSON.parse(t.read(path.join(stage, ".commit")));
        assert.deepEqual([...commit.old].sort(), ["a.json", "b.json"]);
        return true;
      },
    );
  } finally { fs.renameSync = real; done(t); }
});

test("a swap that fails part way puts the old cases back and keeps the new recording", async () => {
  const t = tempCases({ "a.json.gz": "old a", "b.json.gz": "old b", "stale.json": "old stale" });
  const real = fs.renameSync;
  let intoCases = 0;
  fs.renameSync = (from, to) => {
    if (path.dirname(to) === t.cd && ++intoCases === 2) throw Object.assign(new Error("EBUSY: file is locked"), { code: "EBUSY" });
    return real(from, to);
  };
  try {
    let err;
    await assert.rejects(
      stageCases(t.cd, async (write) => { write("a.json", "new a"); write("b.json", "new b"); }),
      (e) => { err = e; return /EBUSY/.test(e.message) && /kept in .*\.kept-/.test(e.message); },
    );
    fs.renameSync = real;
    assert.deepEqual(t.list().filter((f) => !f.startsWith(".")), ["a.json.gz", "b.json.gz", "stale.json"]);
    assert.deepEqual(t.list().filter((f) => f.startsWith(".record-")), []);
    assert.equal(zlib.gunzipSync(fs.readFileSync(path.join(t.cd, "a.json.gz"))).toString(), "old a");
    const next = child(t.cd, 'await stageCases(cd, async (write) => { write("c.json", "after"); });');
    assert.equal(next.status, 0, next.stderr);
    const kept = t.list().filter((f) => f.startsWith(".kept-"));
    assert.equal(kept.length, 1);
    const keptDir = path.join(t.cd, kept[0]);
    assert.ok(err.message.includes(keptDir), err.message);
    assert.deepEqual(fs.readdirSync(keptDir).filter((f) => f.endsWith(".json")).sort(), ["a.json", "b.json"]);
    assert.equal(fs.readFileSync(path.join(keptDir, "a.json"), "utf8"), "new a");
    assert.equal(fs.readFileSync(path.join(keptDir, "b.json"), "utf8"), "new b");
  } finally { fs.renameSync = real; done(t); }
});

test(".gitignore ignores both .record-* and .kept-* under games/*/cases/", (t) => {
  const probe = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: repoRoot, encoding: "utf8" });
  if (probe.error || probe.status !== 0 || probe.stdout.trim() !== "true") {
    t.skip("git checkout not available");
    return;
  }
  const paths = ["games/2048/cases/.record-test/a.json", "games/2048/cases/.kept-test/a.json"];
  const r = spawnSync("git", ["check-ignore", ...paths], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split(/\r?\n/), paths);
});

function child(cd, body) {
  const code = `import { stageCases } from ${JSON.stringify(stageUrl)}; import fs from "node:fs"; const cd = ${JSON.stringify(cd)}; ${body}`;
  return spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" });
}

test("a recording killed while it records leaves the old cases, and the next recording sweeps its stage", async () => {
  const t = tempCases({ "a.json.gz": "old a", "b.json.gz": "old b" });
  try {
    const r = child(t.cd, `await stageCases(cd, async (write) => { write("a.json", "new a"); process.kill(process.pid, "SIGKILL"); });`);
    assert.equal(r.signal, "SIGKILL");
    assert.deepEqual(t.list().filter((f) => !f.startsWith(".")), ["a.json.gz", "b.json.gz"]);
    assert.equal(t.list().filter((f) => f.startsWith(".record-")).length, 1);
    await stageCases(t.cd, async (write) => { write("a.json", "n a"); write("b.json", "n b"); });
    assert.deepEqual(t.list(), ["a.json", "b.json"]);
  } finally { done(t); }
});

test("a recording killed in the middle of the swap is undone by the next one", async () => {
  const t = tempCases({ "a.json.gz": "old a", "b.json.gz": "old b", "c.json": "old c" });
  try {
    const r = child(t.cd, `
      const real = fs.renameSync; let n = 0;
      fs.renameSync = (a, b) => { real(a, b); if (++n === 5) process.kill(process.pid, "SIGKILL"); };
      await stageCases(cd, async (write) => { write("a.json", "new a"); write("b.json", "new b"); });`);
    assert.equal(r.signal, "SIGKILL");
    const mixed = t.list().filter((f) => !f.startsWith("."));
    assert.notDeepEqual(mixed, ["a.json.gz", "b.json.gz", "c.json"]);
    sweepStages(t.cd);
    assert.deepEqual(t.list(), ["a.json.gz", "b.json.gz", "c.json"]);
    assert.equal(zlib.gunzipSync(fs.readFileSync(path.join(t.cd, "b.json.gz"))).toString(), "old b");
    assert.equal(t.read("c.json"), "old c");
  } finally { done(t); }
});

test("an earlier recording the next one cannot undo is named in the error and its stage is kept", async () => {
  const t = tempCases({ "a.json": "new a" });
  const stage = path.join(t.cd, ".record-OLD1");
  fs.mkdirSync(path.join(stage, ".old"), { recursive: true });
  fs.writeFileSync(path.join(stage, ".pid"), String(spawnSync(process.execPath, ["-e", ""]).pid ?? 0));
  fs.writeFileSync(path.join(stage, ".commit"), JSON.stringify({ old: ["a.json"], new: ["a.json"] }));
  fs.writeFileSync(path.join(stage, ".old", "a.json"), "old a");
  const real = fs.renameSync;
  const denied = new Error("EPERM: operation not permitted, rename");
  fs.renameSync = (from, to) => {
    if (path.basename(path.dirname(from)) === ".old") throw denied;
    return real(from, to);
  };
  try {
    await assert.rejects(
      stageCases(t.cd, async (write) => { write("b.json", "new b"); }),
      (err) => {
        assert.equal(err.cause, denied);
        assert.match(err.message, /^EPERM: operation not permitted, rename/);
        assert.match(err.message, /an earlier recording could not be undone/);
        assert.ok(err.message.includes(stage), err.message);
        return true;
      },
    );
    assert.deepEqual(t.list(), [".record-OLD1"]);
    assert.deepEqual(JSON.parse(t.read(path.join(".record-OLD1", ".commit"))), { old: ["a.json"], new: ["a.json"] });
    assert.equal(t.read(path.join(".record-OLD1", ".old", "a.json")), "old a");
    assert.equal(t.read(path.join(".record-OLD1", "a.json")), "new a");
  } finally { fs.renameSync = real; done(t); }
});

test("a killed recording that had finished its swap is only cleaned up, never undone", async () => {
  const t = tempCases({ "a.json.gz": "old a" });
  try {
    const r = child(t.cd, `
      const real = fs.rmSync;
      fs.rmSync = (p, o) => { if (String(p).includes(".record-")) process.kill(process.pid, "SIGKILL"); return real(p, o); };
      await stageCases(cd, async (write) => { write("a.json", "new a"); });`);
    assert.equal(r.signal, "SIGKILL");
    assert.deepEqual(t.list().filter((f) => !f.startsWith(".")), ["a.json"]);
    sweepStages(t.cd);
    assert.deepEqual(t.list(), ["a.json"]);
    assert.equal(t.read("a.json"), "new a");
  } finally { done(t); }
});

test("a stage that cannot be removed after its swap finished is named, and the new cases stay", async () => {
  const t = tempCases({ "a.json": "old a" });
  const real = fs.rmSync;
  const busy = new Error("EBUSY: resource busy or locked, rmdir");
  fs.rmSync = (p, o) => {
    if (fs.existsSync(path.join(p, ".done"))) throw busy;
    return real(p, o);
  };
  try {
    await assert.rejects(
      stageCases(t.cd, async (write) => { write("a.json", "new a"); }),
      (err) => {
        assert.equal(err.cause, busy);
        assert.match(err.message, /^EBUSY: resource busy or locked, rmdir/);
        assert.match(err.message, /the new cases are in place/);
        assert.match(err.message, /the next record removes it/);
        const stage = t.list().find((f) => f.startsWith(".record-"));
        assert.ok(stage, t.list().join(", "));
        assert.ok(err.message.includes(path.join(t.cd, stage)), err.message);
        return true;
      },
    );
    assert.equal(t.read("a.json"), "new a");
    const stage = t.list().find((f) => f.startsWith(".record-"));
    assert.ok(fs.existsSync(path.join(t.cd, stage, ".done")));
    fs.rmSync = real;
    fs.writeFileSync(path.join(t.cd, stage, ".pid"), String(spawnSync(process.execPath, ["-e", ""]).pid ?? 0));
    sweepStages(t.cd);
    assert.deepEqual(t.list(), ["a.json"]);
    assert.equal(t.read("a.json"), "new a");
  } finally { fs.rmSync = real; done(t); }
});

test("a stage of a recording that is still running is not swept", async () => {
  const t = tempCases({ "a.json": "old a" });
  try {
    const dead = spawnSync(process.execPath, ["-e", ""]).pid ?? 0;
    fs.mkdirSync(path.join(t.cd, ".record-live"));
    fs.writeFileSync(path.join(t.cd, ".record-live", ".pid"), String(process.pid));
    fs.mkdirSync(path.join(t.cd, ".record-dead"));
    fs.writeFileSync(path.join(t.cd, ".record-dead", ".pid"), String(dead));
    await stageCases(t.cd, async (write) => { write("a.json", "new a"); });
    assert.deepEqual(t.list(), [".record-live", "a.json"]);
  } finally { done(t); }
});

test("a recovery marker that could not be written does not block the next recording", async () => {
  const t = tempCases({ "a.json.gz": "old a" });
  try {
    const r = child(t.cd, `
      const real = fs.writeFileSync;
      fs.writeFileSync = (p, d, ...o) => {
        if (/\\.commit/.test(String(p))) { real(p, String(d).slice(0, 5)); throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" }); }
        return real(p, d, ...o);
      };
      await stageCases(cd, async (write) => { write("a.json", "new a"); });`);
    assert.notEqual(r.status, 0);
    assert.deepEqual(t.list().filter((f) => !f.startsWith(".")), ["a.json.gz"]);
    await stageCases(t.cd, async (write) => { write("a.json", "n a"); });
    assert.deepEqual(t.list(), ["a.json"]);
    assert.equal(t.read("a.json"), "n a");
  } finally { done(t); }
});

test("a swap that cannot be finalised puts the old cases back", async () => {
  const t = tempCases({ "a.json.gz": "old a", "b.json": "old b" });
  try {
    const r = child(t.cd, `
      const real = fs.renameSync;
      fs.renameSync = (a, b) => { if (String(b).endsWith(".done")) throw Object.assign(new Error("EIO"), { code: "EIO" }); return real(a, b); };
      await stageCases(cd, async (write) => { write("a.json", "new a"); write("b.json", "new b"); });`);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /EIO/);
    assert.deepEqual(t.list().filter((f) => !f.startsWith(".")), ["a.json.gz", "b.json"]);
    assert.equal(t.read("b.json"), "old b");
  } finally { done(t); }
});

test("a full recording leaves a dot-prefixed json alone, as the loader does", async () => {
  const t = tempCases({ "a.json": "old a", ".hidden.json": "keep me", ".hidden.json.gz": "keep me too" });
  try {
    await stageCases(t.cd, async (write) => { write("a.json", "new a"); });
    assert.deepEqual(t.list(), [".hidden.json", ".hidden.json.gz", "a.json"]);
    assert.equal(t.read(".hidden.json"), "keep me");
  } finally { done(t); }
});

test("a stage whose .pid is empty is treated as unknown: kept while young, swept once old", async () => {
  const t = tempCases({ "a.json": "old a" });
  try {
    const stage = path.join(t.cd, ".record-new");
    fs.mkdirSync(stage);
    fs.writeFileSync(path.join(stage, ".pid"), "");
    sweepStages(t.cd);
    assert.ok(fs.existsSync(stage), "a recording that has only just created its .pid must not lose its stage");
    const old = new Date(Date.now() - 120000);
    fs.utimesSync(stage, old, old);
    sweepStages(t.cd);
    assert.ok(!fs.existsSync(stage));
  } finally { done(t); }
});

test("sweepStages skips a broken .record-* symlink without throwing", () => {
  const t = tempCases({ "a.json": "old a" });
  try {
    fs.symlinkSync(path.join(t.root, "missing-target"), path.join(t.cd, ".record-dangling"));
    sweepStages(t.cd);
    assert.ok(fs.lstatSync(path.join(t.cd, ".record-dangling")).isSymbolicLink());
  } finally { done(t); }
});
