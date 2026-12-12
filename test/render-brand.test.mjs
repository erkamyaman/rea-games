// Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// A stand-in for Playwright that only records the pages it is asked to show and writes empty screenshots.
const fakePlaywright = `
const fs = require("fs");
const page = () => ({
  setContent: async (html) => fs.appendFileSync(process.env.FAKE_PW_LOG, JSON.stringify(html) + "\\n"),
  screenshot: async ({ path }) => fs.writeFileSync(path, ""),
});
exports.chromium = { launch: async () => ({ newPage: async () => page(), close: async () => {} }) };
`;

test("render-brand finds Playwright through PLAYWRIGHT_PATH and names the ports the README lists", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-brand-"));
  try {
    for (const f of ["docs/assets/logo.svg", "docs/brand/logo-dark.svg", "docs/brand/logo-light.svg"]) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.copyFileSync(path.join(root, f), path.join(dir, f));
    }
    fs.mkdirSync(path.join(dir, "pw"));
    fs.writeFileSync(path.join(dir, "pw", "index.js"), fakePlaywright);
    for (const f of ["scripts/render-brand.mjs", "lib/playwright.mjs"]) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.copyFileSync(path.join(root, f), path.join(dir, f));
    }
    const log = path.join(dir, "log.txt");
    const env = { ...process.env, PLAYWRIGHT_PATH: path.join(dir, "pw"), FAKE_PW_LOG: log };
    delete env.NODE_PATH;
    const r = spawnSync(process.execPath, [path.join(dir, "scripts/render-brand.mjs"), path.join(dir, "preview.png")], { cwd: dir, env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const pages = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const social = pages.find((p) => p.includes("Reverse-engineer any game"));
    for (const word of ["Godot", "Bevy", "Unity"]) assert.match(social, new RegExp(word), word);
    assert.doesNotMatch(social, /web · Rust · Godot/);
    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    for (const word of ["Godot", "Bevy", "Unity"]) assert.match(readme, new RegExp(word), `README mentions ${word}`);

    // From another directory it still reads and writes docs/ in its own root; the preview path stays relative to the cwd.
    fs.rmSync(path.join(dir, "docs/assets/logo.png"));
    const elsewhere = path.join(dir, "elsewhere");
    fs.mkdirSync(elsewhere);
    const r2 = spawnSync(process.execPath, [path.join(dir, "scripts/render-brand.mjs"), "preview.png"], { cwd: elsewhere, env, encoding: "utf8" });
    assert.equal(r2.status, 0, r2.stderr);
    assert.ok(fs.existsSync(path.join(dir, "docs/assets/logo.png")), "wrote docs/assets/logo.png in the temp root");
    assert.ok(fs.existsSync(path.join(elsewhere, "preview.png")), "wrote the preview relative to the cwd");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
