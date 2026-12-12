// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPlaywright, playwrightPlaces } from "../lib/playwright.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const drivers = fs.readdirSync(path.join(root, "games"))
  .map((g) => path.join("games", g, "driver.mjs"))
  .filter((f) => fs.existsSync(path.join(root, f)));

function installedHere() {
  try { loadPlaywright(); return true; } catch { return false; }
}

test("PLAYWRIGHT_PATH is one of the places searched", () => {
  assert.ok(playwrightPlaces({ PLAYWRIGHT_PATH: "/somewhere/playwright" }).includes("/somewhere/playwright"));
  assert.ok(!playwrightPlaces({}).includes(undefined));
  assert.ok(playwrightPlaces({ PLAYWRIGHT_PATH: "rel/playwright" }).includes(path.resolve("rel/playwright")));
});

test("loads a Playwright install outside the repository by its path", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-playwright-"));
  try {
    const pw = path.join(dir, "playwright");
    fs.mkdirSync(pw);
    fs.writeFileSync(path.join(pw, "index.js"), "module.exports = { chromium: 'fake' };\n");
    assert.equal(loadPlaywright([path.join(dir, "missing"), pw]).chromium, "fake");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("says to set PLAYWRIGHT_PATH when no place has Playwright", () => {
  const missing = path.join(os.tmpdir(), "rea-games-no-playwright");
  assert.throws(
    () => loadPlaywright([missing]),
    (e) =>
      /playwright not found; set PLAYWRIGHT_PATH/.test(e.message) &&
      e.message.includes(`(looked in: ${missing})`) &&
      e.message.includes("npm install --no-save playwright && npx playwright install chromium")
  );
});

test("a PLAYWRIGHT_PATH that points at node_modules is named, with the playwright folder inside it suggested", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-playwright-"));
  try {
    const modules = path.join(dir, "node_modules");
    const pw = path.join(modules, "playwright");
    fs.mkdirSync(pw, { recursive: true });
    fs.writeFileSync(path.join(pw, "index.js"), "module.exports = { chromium: 'fake' };\n");
    const env = { PLAYWRIGHT_PATH: modules };
    assert.throws(
      () => loadPlaywright([modules], env),
      (e) =>
        e.message.includes(`PLAYWRIGHT_PATH=${modules}`) &&
        e.message.includes("must be the playwright folder itself") &&
        e.message.includes(`try PLAYWRIGHT_PATH=${pw}`) &&
        !/set PLAYWRIGHT_PATH/.test(e.message)
    );
    const empty = path.join(dir, "empty");
    fs.mkdirSync(empty);
    assert.throws(
      () => loadPlaywright([empty], { PLAYWRIGHT_PATH: empty }),
      (e) => e.message.includes(`PLAYWRIGHT_PATH=${empty}`) && !/try PLAYWRIGHT_PATH/.test(e.message) && !/set PLAYWRIGHT_PATH/.test(e.message)
    );
    assert.equal(loadPlaywright([pw], { PLAYWRIGHT_PATH: pw }).chromium, "fake");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a Playwright install that is found but fails to load is reported with its path and reason, not as missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-playwright-"));
  try {
    const broken = path.join(dir, "broken");
    fs.mkdirSync(broken);
    fs.writeFileSync(path.join(broken, "index.js"), "throw new Error('Cannot read the browsers');\n");
    const half = path.join(dir, "half");
    fs.mkdirSync(half);
    fs.writeFileSync(path.join(half, "index.js"), "require('rea-games-no-such-dependency');\n");
    assert.throws(() => loadPlaywright([path.join(dir, "missing"), broken]), (e) => e.message.includes(broken) && /Cannot read the browsers/.test(e.message) && !/not found/.test(e.message));
    assert.throws(() => loadPlaywright([half]), (e) => e.message.includes(half) && /rea-games-no-such-dependency/.test(e.message) && !/not found/.test(e.message));
    const pw = path.join(dir, "playwright");
    fs.mkdirSync(pw);
    fs.writeFileSync(path.join(pw, "index.js"), "module.exports = { chromium: 'fake' };\n");
    assert.equal(loadPlaywright([broken, pw]).chromium, "fake");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const scripts = fs.readdirSync(path.join(root, "scripts")).filter((f) => /^demo-.*\.mjs$/.test(f)).map((f) => path.join("scripts", f));

test("every demo script loads Playwright through lib/playwright.mjs", () => {
  assert.ok(scripts.length > 0);
  for (const f of scripts) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    assert.match(src, /from "\.\.\/lib\/playwright\.mjs"/, f);
    assert.doesNotMatch(src, /require\(\s*["']playwright["']\s*\)/, f);
    assert.doesNotMatch(src, /PLAYWRIGHT_PATH/, `${f} has its own lookup`);
  }
});

test("every browser driver loads Playwright through lib/playwright.mjs", () => {
  assert.ok(drivers.includes(path.join("games", "dino", "driver.mjs")));
  for (const f of drivers) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    assert.match(src, /from "\.\.\/\.\.\/lib\/playwright\.mjs"/, f);
    assert.doesNotMatch(src, /require\(\s*["']playwright["']\s*\)/, f);
  }
});

test("the Dino driver says to set PLAYWRIGHT_PATH when Playwright is missing", { skip: installedHere() && "Playwright is installed here" }, async () => {
  const { openOriginal } = await import("../games/dino/driver.mjs");
  await assert.rejects(openOriginal(), /playwright not found; set PLAYWRIGHT_PATH/);
});
