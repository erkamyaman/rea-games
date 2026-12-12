// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { listGames, loadGame } from "../lib/verify.mjs";
import { PLACEHOLDER_LICENSE, PLACEHOLDER_REPO } from "../lib/scaffold.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("every game names its original as a GitHub owner/repo", () => {
  const games = listGames(root);
  assert.ok(games.length > 0);
  for (const g of games) {
    const { meta } = loadGame(root, g);
    assert.match(meta.original?.repo ?? "", /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/, g);
  }
});

test("every game fills in original placeholders and points to an existing original folder", () => {
  const games = listGames(root);
  assert.ok(games.length > 0);
  for (const g of games) {
    const { meta } = loadGame(root, g);
    assert.notEqual(meta.original?.repo, PLACEHOLDER_REPO, `${g}: original.repo is still ${PLACEHOLDER_REPO}`);
    assert.notEqual(meta.original?.license, PLACEHOLDER_LICENSE, `${g}: original.license is still ${PLACEHOLDER_LICENSE}`);
    const origPath = meta.original?.path;
    assert.ok(origPath && fs.statSync(path.join(root, origPath), { throwIfNoEntry: false })?.isDirectory(), `${g}: original.path does not exist (${origPath})`);
  }
});

test("every game lists its original in NOTICE", () => {
  const games = listGames(root);
  assert.ok(games.length > 0);
  const entries = new Map();
  let current = null;
  for (const line of fs.readFileSync(path.join(root, "NOTICE"), "utf8").split(/\r?\n/)) {
    const match = line.match(/^  (\S+)(?:[ \t]|$)/);
    if (match) {
      current = match[1];
      entries.set(current, `${entries.get(current) ?? ""}\n${line}`);
    } else if (current && /^(?:  [ \t]+|\t\s*)\S/.test(line)) {
      entries.set(current, `${entries.get(current)}\n${line}`);
    } else {
      current = null;
    }
  }
  for (const g of games) {
    const { meta } = loadGame(root, g);
    const origPath = meta.original?.path;
    const entry = origPath ? entries.get(origPath) : undefined;
    assert.ok(entry, `${g}: NOTICE has no entry for ${origPath}`);
    const origRepo = meta.original?.repo;
    const repoUrl = `https://github.com/${origRepo}`;
    assert.ok(origRepo && entry.split(/\s+/).includes(repoUrl), `${g}: NOTICE entry for ${origPath} is missing ${repoUrl}`);
  }
});

test("every game.json is formatted like rea-games new with a trailing newline", () => {
  const games = listGames(root);
  assert.ok(games.length > 0);
  for (const g of games) {
    const rel = `games/${g}/game.json`;
    const text = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(text, JSON.stringify(JSON.parse(text), null, 2) + "\n", rel);
  }
});
