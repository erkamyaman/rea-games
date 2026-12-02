// Run with: npm test
// openOriginal: when a step after the browser started fails (page missing, load timeout), the browser (and for Mines its
// static server) is closed before the error reaches the caller. Runs each driver in a child process against a stand-in
// for Playwright, so no Chromium is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const FAKE = `
const fs = require("node:fs");
const log = (s) => fs.appendFileSync(process.env.FAKE_LOG, s + "\\n");
const page = () => new Proxy({}, { get: (_, k) => (k === "then" ? undefined : async () => { if (k === process.env.FAKE_FAIL) throw new Error("page." + k + " failed"); return k === "evaluate" ? 600 : undefined; }) });
const browser = () => ({ newPage: async () => page(), newContext: async () => ({ newPage: async () => page(), route: async () => {} }), close: async () => { log("closed"); if (process.env.FAKE_CLOSE_FAILS) throw new Error("close failed"); } });
module.exports = { chromium: { launch: async () => { log("launched"); return browser(); } } };
`;

function tree(game) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-open-"));
  fs.mkdirSync(path.join(top, "lib"));
  fs.copyFileSync(path.join(root, "lib/playwright.mjs"), path.join(top, "lib/playwright.mjs"));
  fs.cpSync(path.join(root, "games", game), path.join(top, "games", game), { recursive: true, filter: (f) => !/[\\/](cases|ports)([\\/]|$)/.test(f) });
  fs.mkdirSync(path.join(top, "fake-playwright"));
  fs.writeFileSync(path.join(top, "fake-playwright/index.js"), FAKE);
  return top;
}

function open(game, env) {
  const top = tree(game);
  const log = path.join(top, "log.txt");
  fs.writeFileSync(log, "");
  const driver = pathToFileURL(path.join(top, "games", game, "driver.mjs")).href;
  const code = `import { openOriginal } from ${JSON.stringify(driver)};
    let handle = null;
    try { handle = await openOriginal({ seed: 1 }); console.log("opened"); } catch (e) { console.log("threw " + e.message); }
    if (handle) { try { await handle.close(); console.log("closed by caller"); } catch (e) { console.log("close threw " + e.message); } }`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], {
    encoding: "utf8", timeout: 15000, env: { ...process.env, NODE_PATH: "", PLAYWRIGHT_PATH: path.join(top, "fake-playwright"), FAKE_LOG: log, ...env },
  });
  const events = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
  fs.rmSync(top, { recursive: true, force: true });
  return { ...r, events };
}

for (const game of ["blocks", "bricks", "canvas-bird", "cruel-mines", "dino", "mines", "paddles", "rocks", "snake"]) {
  test(`${game}: the browser is closed when the page fails to load, and the process has nothing left open`, () => {
    const r = open(game, { FAKE_FAIL: "goto" });
    assert.equal(r.error, undefined, "the process must end by itself (a server left open keeps it alive)");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /threw page\.goto failed/);
    assert.deepEqual(r.events, ["launched", "closed"]);
  });

  test(`${game}: a failing close does not hide the load error`, () => {
    const r = open(game, { FAKE_FAIL: "goto", FAKE_CLOSE_FAILS: "1" });
    assert.equal(r.error, undefined);
    assert.match(r.stdout, /threw page\.goto failed/);
  });
}

// Rocks checks the canvas size right after loading, which the stand-in cannot answer, so it is left out here.
for (const game of ["blocks", "canvas-bird", "dino", "mines"]) {
  test(`${game}: opens, and close() closes the browser`, () => {
    const r = open(game, {});
    assert.equal(r.error, undefined);
    assert.match(r.stdout, /opened\nclosed by caller/);
    assert.deepEqual(r.events, ["launched", "closed"]);
  });
}

test("mines: close() shuts the static server even when closing the browser throws", () => {
  const r = open("mines", { FAKE_CLOSE_FAILS: "1" });
  assert.equal(r.error, undefined, "the process must end by itself");
  assert.match(r.stdout, /close threw close failed/);
});

test("mines: Playwright missing leaves no server behind", () => {
  const top = tree("mines");
  const driver = pathToFileURL(path.join(top, "games/mines/driver.mjs")).href;
  const code = `import { openOriginal } from ${JSON.stringify(driver)}; try { await openOriginal({ seed: 1 }); } catch (e) { console.log("threw " + e.message); }`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", timeout: 15000, env: { ...process.env, NODE_PATH: "", PLAYWRIGHT_PATH: path.join(top, "missing"), PATH: process.env.PATH } });
  fs.rmSync(top, { recursive: true, force: true });
  assert.equal(r.error, undefined, "the process must end by itself");
  assert.match(r.stdout, /threw/);
});
