// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scaffold } from "../lib/scaffold.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("STATUS names the Bevy version the ports are locked to", () => {
  const locked = new Set();
  for (const g of fs.readdirSync(path.join(root, "games"))) {
    const lock = path.join(root, "games", g, "ports/bevy/Cargo.lock");
    if (!fs.existsSync(lock)) continue;
    locked.add(fs.readFileSync(lock, "utf8").match(/name = "bevy"\nversion = "([^"]+)"/)[1]);
  }
  assert.equal(locked.size, 1, [...locked].join(", "));
  const [version] = locked;
  const status = read("docs/STATUS.md");
  assert.ok(status.includes(`Bevy ${version}`) || status.includes(`(${version}`), `STATUS never names Bevy ${version}`);
  for (const line of status.split("\n")) {
    if (/\b0\.19\b/.test(line)) assert.ok(line.includes(version), `STATUS gives Bevy 0.19 as current: ${line.slice(0, 120)}`);
  }
});

test("STATUS counts the paddle hits with spin the way GAME.md does", () => {
  const spec = read("games/paddles/GAME.md").match(/\| paddle hits \/ with spin \/ wall bounces \| ([\d,]+) \/ ([\d,]+)/);
  const status = read("docs/STATUS.md").replace(/\s+/g, " ").match(/([\d,]+) paddle hits \(([\d,]+) with spin\)/);
  assert.ok(spec && status);
  assert.deepEqual(status.slice(1), spec.slice(1));
});

// The names in a written list such as "(Bricks, Paddles, Snake and the 2048 Unity port)", whole, so "Mines" is not
// found inside "Cruel Mines".
const listed = (text) => new Set(text.split(/, | and (?:the )?/).map((s) => s.trim()));

test("STATUS lists every Windows-measured section in its opening", () => {
  const status = read("docs/STATUS.md");
  const opening = listed(status.split("\n## ")[0].replace(/\s+/g, " ").match(/measured on Windows say so \(([^)]*)\)/)[1]);
  const sections = status.split(/\n(?=## )/).slice(1).filter((s) => /(Measured|measured|Checked) on Windows/.test(s));
  // the name is the heading without its part in brackets: "## Rocks (space rocks)" gives "Rocks"
  const names = sections.map((s) => s.match(/^## (.*)/)[1].replace(/\s*\(.*\)\s*$/, ""));
  assert.ok(names.length >= 6, names.join(", "));
  for (const name of names) assert.ok(opening.has(name), `${name} is not in the opening list`);
});

// The README play table has one row per game, found by its play link; its first cell (without brackets) is the name.
function playRows() {
  const readme = read("README.md");
  const rows = {};
  for (const g of fs.readdirSync(path.join(root, "games"))) {
    const row = readme.split("\n").find((l) => l.startsWith("| ") && l.includes(`/play/${g}.html`));
    if (row) rows[g] = { row, name: row.split("|")[1].trim().replace(/\s*\(.*\)$/, "") };
  }
  return { readme, rows };
}
const gameJson = (g) => JSON.parse(read(`games/${g}/game.json`));
const withWeb = fs.readdirSync(path.join(root, "games")).filter((g) => fs.existsSync(path.join(root, "games", g, "game.json")) && gameJson(g).ports.web);

test("the README Engines table's Web row names every game with a web port", () => {
  const { readme, rows } = playRows();
  const row = readme.split("\n").find((l) => l.startsWith("| Web "));
  assert.ok(row, "no Web row in the Engines table");
  const web = listed(row.match(/every game \(([^)]*)\)/)[1]);
  assert.ok(withWeb.length >= 10, withWeb.join(", "));
  for (const g of withWeb) {
    assert.ok(rows[g], `${g} has no row in the README play table`);
    assert.ok(web.has(rows[g].name), `${rows[g].name} is not in the Web row`);
  }
});

test("the README play table names every port a game has", () => {
  const { rows } = playRows();
  const word = { web: "web", godot: "Godot", bevy: "Bevy", unity: "Unity" };
  for (const g of withWeb) {
    const verified = rows[g].row.split("|")[4];
    for (const port of Object.keys(gameJson(g).ports)) {
      assert.ok(word[port], `no README word for the ${port} port of ${g}`);
      assert.ok(verified.includes(word[port]), `${rows[g].name}'s play table row does not name its ${word[port]} port`);
    }
  }
});

test("NOTICE says where an original keeps its licence when it is not the folder root", () => {
  const notice = read("NOTICE");
  for (const g of fs.readdirSync(path.join(root, "originals"))) {
    if (fs.existsSync(path.join(root, "originals", g, "LICENSE"))) continue;
    const found = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
        const p = `${d}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/^licen[cs]e(\.\w+)?$/i.test(e.name)) found.push(p);
      }
    };
    walk(`originals/${g}`);
    assert.ok(found.length > 0, g);
    for (const f of found) assert.ok(notice.replace(/\s+/g, " ").includes(f.replace(`originals/${g}/`, "")), `${f} is not named in NOTICE`);
  }
});

function requiredGameMdSections() {
  const spec = read("docs/game-md.md").replace(/\r\n/g, "\n");
  const section = spec.split("## Required sections, in order")[1].split(/\n## /)[0];
  const headings = [...section.matchAll(/^### (.+)$/gm)].map((m) => m[1].trim());
  assert.ok(headings.length >= 2 && headings[0].startsWith("Title"), "docs/game-md.md missing Title and Original line");
  return headings.slice(1);
}

function checkGameMd(file, content, required) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  assert.match(lines[0], /^# .+: behavior spec$/, `${file}: first line must be "# <game>: behavior spec"`);
  const firstSection = lines.findIndex((l) => l.startsWith("## "));
  const intro = lines.slice(1, firstSection === -1 ? lines.length : firstSection);
  assert.ok(intro.some((l) => l.startsWith("Original:")), `${file}: missing "Original:" line after title`);

  const headings = lines.filter((l) => l.startsWith("## ")).map((l) => l.slice(3).trim());
  let pos = 0;
  for (const req of required) {
    const idx = headings.indexOf(req, pos);
    if (idx === -1) {
      if (req.startsWith("Randomness")) continue;
      const where = headings.includes(req) ? "out-of-order" : "missing";
      assert.fail(`${file}: ${where} required heading "## ${req}"`);
    }
    pos = idx + 1;
  }
}

test("every GAME.md and the scaffolded GAME.md keep the required sections in order", () => {
  const required = requiredGameMdSections();
  const games = fs.readdirSync(path.join(root, "games")).filter((g) => fs.existsSync(path.join(root, "games", g, "GAME.md")));
  assert.ok(games.length >= 10, games.join(", "));
  for (const g of games) {
    const file = `games/${g}/GAME.md`;
    checkGameMd(file, read(file), required);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-doc-"));
  try {
    scaffold(tmp, "sample-game");
    checkGameMd("scaffold(sample-game)/GAME.md", fs.readFileSync(path.join(tmp, "games/sample-game/GAME.md"), "utf8"), required);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
