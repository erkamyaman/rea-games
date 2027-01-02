// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createSandboxExecutor, runReaBuild, DEFAULT_MAX_TOKENS } from "../lib/build.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const EXPECTED_TRACE = [{ score: 0 }, { score: 10 }, { score: 25 }];
const RECORDED_CASE = JSON.stringify({
  game: "demo",
  name: "basic",
  tape: [0.25],
  inputs: ["a", "b"],
  trace: EXPECTED_TRACE,
});

function makeTempRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rea-games-build-")));
  fs.mkdirSync(path.join(dir, "games/demo/cases"), { recursive: true });
  fs.mkdirSync(path.join(dir, "games/demo/ports/web"), { recursive: true });
  fs.mkdirSync(path.join(dir, "originals/demo"), { recursive: true });
  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });

  fs.writeFileSync(path.join(dir, "docs/game-md.md"), "# GAME.md format\n");
  fs.writeFileSync(path.join(dir, "originals/demo/game.js"), "export const STEP_POINTS = [10, 15];\n");
  fs.writeFileSync(path.join(dir, "games/demo/game.json"), JSON.stringify({
    name: "demo",
    original: { repo: "test/demo", license: "MIT", path: "originals/demo" },
    record: "record.mjs",
    ports: { web: { cmd: ["node", "ports/web/run.mjs"] } },
  }, null, 2));
  fs.writeFileSync(path.join(dir, "games/demo/record.mjs"), "export function record() {}\n");
  fs.writeFileSync(path.join(dir, "games/demo/cases/basic.json"), RECORDED_CASE);
  fs.writeFileSync(path.join(dir, "games/demo/ports/web/run.mjs"), `
const c = JSON.parse(Buffer.concat(await Array.fromAsync(process.stdin)).toString("utf8"));
process.stdout.write(JSON.stringify({ trace: [{ score: 0 }, { score: 999 }, { score: 999 }], tapeUsed: c.tape.length }));
`);
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("sandbox executor protects verification oracle and blocks path traversal", () => {
  const repo = makeTempRepo();
  try {
    const exec = createSandboxExecutor(repo.dir, "demo", "web");

    // Allowed reads
    const orig = exec("read_file", { path: "originals/demo/game.js" });
    assert.match(orig.output, /1: export const STEP_POINTS/);
    const spec = exec("read_file", { path: "docs/game-md.md" });
    assert.match(spec.output, /GAME\.md format/);

    // Blocked path traversal
    const escapeRead = exec("read_file", { path: "../package.json" });
    assert.match(escapeRead.output, /^Error: read_file only allowed/);
    const escapeWrite = exec("write_file", { path: "originals/demo/hack.js", content: "x" });
    assert.match(escapeWrite.output, /^Error: write_file only allowed/);

    // Protected oracle files cannot be overwritten
    for (const protectedPath of [
      "games/demo/record.mjs",
      "games/demo/game.json",
      "games/demo/cases/basic.json",
      "games/demo/cases/fake.json",
    ]) {
      const res = exec("write_file", { path: protectedPath, content: "tampered" });
      assert.match(res.output, /refusing to overwrite verification oracle file/, protectedPath);
    }
    assert.equal(fs.readFileSync(path.join(repo.dir, "games/demo/cases/basic.json"), "utf8"), RECORDED_CASE);

    // Allowed writes inside games/demo/
    const okWrite = exec("write_file", { path: "games/demo/GAME.md", content: "# demo\n" });
    assert.match(okWrite.output, /^Wrote \d+ bytes/);
  } finally {
    repo.cleanup();
  }
});

test("sandbox executor refuses a symlink that escapes the game folder or aliases an oracle file", () => {
  const repo = makeTempRepo();
  try {
    const gameDir = path.join(repo.dir, "games/demo");
    const outside = path.join(repo.dir, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "secret.txt"), "secret\n");
    fs.symlinkSync(outside, path.join(gameDir, "escape"), "dir");
    fs.symlinkSync(path.join(gameDir, "cases"), path.join(gameDir, "alias"), "dir");
    fs.symlinkSync(path.join(gameDir, "record.mjs"), path.join(gameDir, "recorder.mjs"));
    // A link that stays inside the game folder keeps working.
    fs.mkdirSync(path.join(gameDir, "notes"));
    fs.symlinkSync(path.join(gameDir, "notes"), path.join(gameDir, "inside"), "dir");

    const exec = createSandboxExecutor(repo.dir, "demo", "web");

    fs.symlinkSync(path.join(gameDir, "absent"), path.join(gameDir, "dangling"));
    assert.match(exec("write_file", { path: "games/demo/dangling", content: "x" }).output, /^Error:/);
    assert.equal(fs.existsSync(path.join(gameDir, "absent")), false);
    const escapeRead = exec("read_file", { path: "games/demo/escape/secret.txt" });
    assert.match(escapeRead.output, /^Error: read_file only allowed/);
    const escapeList = exec("list_files", { dir: "games/demo/escape" });
    assert.match(escapeList.output, /^Error: list_files only allowed/);
    const escapeWrite = exec("write_file", { path: "games/demo/escape/pwned.txt", content: "x" });
    assert.match(escapeWrite.output, /^Error: write_file only allowed/);
    assert.equal(fs.existsSync(path.join(outside, "pwned.txt")), false);

    // The oracle files stay protected through an alias, not only by their own names.
    const aliasWrite = exec("write_file", { path: "games/demo/alias/basic.json", content: "tampered" });
    assert.match(aliasWrite.output, /refusing to overwrite verification oracle file/);
    assert.equal(fs.readFileSync(path.join(gameDir, "cases/basic.json"), "utf8"), RECORDED_CASE);
    const recorderWrite = exec("write_file", { path: "games/demo/recorder.mjs", content: "tampered" });
    assert.match(recorderWrite.output, /refusing to overwrite verification oracle file/);
    assert.equal(fs.readFileSync(path.join(gameDir, "record.mjs"), "utf8"), "export function record() {}\n");

    const insideWrite = exec("write_file", { path: "games/demo/inside/note.md", content: "# note\n" });
    assert.match(insideWrite.output, /^Wrote \d+ bytes/);
    assert.equal(fs.readFileSync(path.join(gameDir, "notes/note.md"), "utf8"), "# note\n");
  } finally {
    repo.cleanup();
  }
});

test("runReaBuild dry-run validates setup without requiring an API key", async () => {
  const repo = makeTempRepo();
  try {
    const logs: string[] = [];
    const res = await runReaBuild({
      root: repo.dir,
      game: "demo",
      port: "web",
      dryRun: true,
      apiKey: "",
      log: (l) => logs.push(l),
    });
    assert.equal(res.dryRun, true);
    assert.equal(res.turns, 0);
    assert.match(res.summary, new RegExp(`max_tokens=${DEFAULT_MAX_TOKENS}`));
    assert.equal(logs.length, 1);
  } finally {
    repo.cleanup();
  }
});

test("runReaBuild iterates through diff, reasoning budget cliff, 503 retry, and stops on verify pass", async () => {
  const repo = makeTempRepo();
  try {
    const trajPath = path.join(repo.dir, "logs/demo.jsonl");
    const fixedRunner = `
const c = JSON.parse(Buffer.concat(await Array.fromAsync(process.stdin)).toString("utf8"));
process.stdout.write(JSON.stringify({ trace: ${JSON.stringify(EXPECTED_TRACE)}, tapeUsed: c.tape.length }));
`;
    let httpCalls = 0;
    const mockFetch: typeof fetch = async (_url, init) => {
      httpCalls++;
      const payload = JSON.parse(String(init?.body ?? "{}"));
      assert.equal(payload.model, "re");
      assert.equal(payload.max_tokens, 2048);

      // Call 1: verify fails with diff
      if (httpCalls === 1) {
        return new Response(JSON.stringify({
          choices: [{
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              reasoning_content: "Let's inspect the current verify diff first.",
              tool_calls: [{ id: "tc1", type: "function", function: { name: "run_verify", arguments: "{}" } }],
            },
          }],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }), { status: 200 });
      }
      // Call 2: simulate reasoning token budget cliff (finish_reason=length, empty content, no tool calls)
      if (httpCalls === 2) {
        return new Response(JSON.stringify({
          choices: [{
            finish_reason: "length",
            message: {
              role: "assistant",
              content: "",
              reasoning_content: "Long reasoning chain that ran out of tokens...",
            },
          }],
          usage: { prompt_tokens: 150, completion_tokens: 2048 },
        }), { status: 200 });
      }
      // Call 3: simulate transient HTTP 503 from upstream server
      if (httpCalls === 3) {
        return new Response("guardrail_unavailable", { status: 503 });
      }
      // Call 4 (retry of turn 3): write GAME.md + fixed run.mjs + run_verify
      return new Response(JSON.stringify({
        choices: [{
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: "Writing fixed port and verifying.",
            tool_calls: [
              { id: "tc2", type: "function", function: { name: "write_file", arguments: JSON.stringify({ path: "games/demo/GAME.md", content: "# demo spec\n" }) } },
              { id: "tc3", type: "function", function: { name: "write_file", arguments: JSON.stringify({ path: "games/demo/ports/web/run.mjs", content: fixedRunner }) } },
              { id: "tc4", type: "function", function: { name: "run_verify", arguments: "{}" } },
            ],
          },
        }],
        usage: { prompt_tokens: 210, completion_tokens: 95 },
      }), { status: 200 });
    };

    const logs: string[] = [];
    const res = await runReaBuild({
      root: repo.dir,
      game: "demo",
      port: "web",
      model: "re",
      baseUrl: "https://example.invalid/v1",
      apiKey: "test-key",
      maxTurns: 5,
      maxTokens: 2048,
      trajectoryPath: trajPath,
      log: (l) => logs.push(l),
      fetchImpl: mockFetch,
    });

    assert.equal(res.passed, true);
    assert.equal(res.turns, 3);
    assert.equal(httpCalls, 4); // 3 turns + 1 retry for 503
    assert.ok(logs.some((l) => l.includes("reasoning token budget cliff")));
    assert.ok(fs.existsSync(trajPath));
    const trajLines = fs.readFileSync(trajPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(trajLines.some((e) => e.toolResult === "run_verify" && e.verified === true));
  } finally {
    repo.cleanup();
  }
});

test("runReaBuild --mutate breaks the port also when the model stops without calling run_verify", async () => {
  const repo = makeTempRepo();
  try {
    const web = path.join(repo.dir, "games/demo/ports/web");
    fs.writeFileSync(path.join(web, "rules.mjs"), `export const TRACE = ${JSON.stringify(EXPECTED_TRACE)};\n`);
    fs.writeFileSync(path.join(web, "run.mjs"), `
import { TRACE } from "./rules.mjs";
const c = JSON.parse(Buffer.concat(await Array.fromAsync(process.stdin)).toString("utf8"));
process.stdout.write(JSON.stringify({ trace: TRACE, tapeUsed: c.tape.length }));
`);
    const logs: string[] = [];
    const res = await runReaBuild({
      root: repo.dir,
      game: "demo",
      model: "re",
      baseUrl: "https://example.invalid/v1",
      apiKey: "test-key",
      maxTurns: 1,
      mutate: true,
      log: (l) => logs.push(l),
      fetchImpl: async () => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Done." } }] })),
    });
    assert.equal(res.passed, true);
    assert.ok(logs.includes("verified demo / web in 1 turn!"), logs.join("\n"));
    assert.ok(logs.includes("mutation summary: 1/1 mutants killed (100%)"), logs.join("\n"));
  } finally {
    repo.cleanup();
  }
});

test("CLI rea-games build handles usage, validation, and --dry-run on a shipped game", () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(root, "bin/rea-games.mjs"), ...args], { encoding: "utf8" });

  const noGame = run("build");
  assert.equal(noGame.status, 2);
  assert.match(noGame.stderr, /^usage: rea-games build <game>/);

  const badTurns = run("build", "2048", "--max-turns", "0");
  assert.equal(badTurns.status, 2);
  assert.match(badTurns.stderr, /--max-turns must be a positive integer/);

  const badOpt = run("build", "2048", "--bogus");
  assert.equal(badOpt.status, 2);
  assert.match(badOpt.stderr, /unknown option "--bogus"/);

  const dry = run("build", "2048", "--port", "web", "--model", "my-model", "--base-url", "http://localhost:11434/v1", "--dry-run");
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /dry-run: game=2048 port=web/);
  assert.match(dry.stdout, /model=my-model/);
});
