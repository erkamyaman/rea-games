#!/usr/bin/env node
// rea-games: record a game's original, check a port against the recording.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { listGames, loadGame, caseFiles, verifyGames, summaryLines, packCases, packLine, snapshotCases, removeStaleCases } from "../lib/verify.mjs";
import { scaffold } from "../lib/scaffold.mjs";
import { runReaBuild, DEFAULT_MAX_TURNS, DEFAULT_MAX_TOKENS } from "../lib/build.mjs";
import { runMutate, DEFAULT_MUTANT_COUNT } from "../lib/mutate.mjs";
import { inspectGame, formatInspectReport } from "../lib/inspect.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, ...rest] = process.argv.slice(2);

const help = `rea-games: reverse-engineer a game's behavior, then check a rebuild against it

  rea-games list                        games, their ports and recorded cases
  rea-games new <game>                  scaffold games/<game> (game.json, record.mjs, GAME.md, port stub)
  rea-games record <game>               run the original and write cases/*.json
  rea-games inspect <game> [--json]     print recorded state schema, bounds, input alphabet, RNG tape profile, and original hotspots
  rea-games build <game> [options]      drive any OpenAI-compatible model to write GAME.md + port until verify passes
                                          --port <name>         target port in game.json (default: web)
                                          --model <id>          model id (or $REA_MODEL / $OPENAI_MODEL)
                                          --base-url <url>      OpenAI-compatible /v1 endpoint (or $REA_BASE_URL / $OPENAI_BASE_URL)
                                          --max-turns <n>       maximum agentic turns (default: ${DEFAULT_MAX_TURNS})
                                          --max-tokens <n>      per-turn token budget (default: ${DEFAULT_MAX_TOKENS})
                                          --trajectory <file>   append turn-by-turn JSONL log
                                          --mutate              run mutation checks automatically after verify passes
                                          --dry-run             validate setup and print resolved config without calling the API
  rea-games mutate <game> [options]     break a verified port on purpose and prove verify catches each mutant
                                          --port <name>         target port in game.json (default: web)
                                          --count <n>           number of isolated mutants to test (default: ${DEFAULT_MUTANT_COUNT})
  rea-games pack [game|all]             gzip the cases, of every game when left out (the repository keeps them packed)
  rea-games verify [game|all] [--port web|godot|bevy|unity]   replay every case through a port, every game and port when left out
  rea-games --version, -v               print the version from package.json
  rea-games --help, -h                  show this help, on its own or after any command
`;

async function main() {
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") return console.log(help);
  if (cmd === "--version" || cmd === "-v") {
    const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    return console.log(version);
  }
  if (["list", "new", "record", "inspect", "build", "mutate", "pack", "verify"].includes(cmd)) {
    if (rest.includes("--help") || rest.includes("-h")) return console.log(help);
    if (rest.includes("--version") || rest.includes("-v")) {
      const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
      return console.log(version);
    }
    const buildValueFlags = new Set(["--port", "--model", "--base-url", "--max-turns", "--max-tokens", "--trajectory"]);
    const mutateValueFlags = new Set(["--port", "--count"]);
    for (let i = 0; i < rest.length; i++) {
      if (cmd === "inspect" && rest[i] === "--json") continue;
      if (cmd === "verify" && (rest[i] === "--port" || rest[i].startsWith("--port="))) {
        if (rest[i] === "--port") i++;
        continue;
      }
      if (cmd === "inspect") {
    const asJson = rest.includes("--json");
    const positional = rest.filter((a) => a !== "--json");
    if (positional.length === 0 || positional[0] === "all") {
      console.error(`usage: rea-games inspect <game> [--json]   (games: ${listGames(root).join(", ")})`);
      process.exitCode = 2;
      return;
    }
    if (positional.length > 1) {
      console.error(`rea-games: inspect takes one game, got: ${positional.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    const report = inspectGame(root, positional[0]);
    console.log(asJson ? JSON.stringify(report, null, 2) : formatInspectReport(report));
    return;
  }
  if (cmd === "build") {
        if (rest[i] === "--dry-run" || rest[i] === "--mutate") continue;
        const eqIdx = rest[i].indexOf("=");
        const flagName = eqIdx >= 0 ? rest[i].slice(0, eqIdx) : rest[i];
        if (buildValueFlags.has(flagName)) {
          if (eqIdx < 0) i++;
          continue;
        }
      }
      if (cmd === "mutate") {
        const eqIdx = rest[i].indexOf("=");
        const flagName = eqIdx >= 0 ? rest[i].slice(0, eqIdx) : rest[i];
        if (mutateValueFlags.has(flagName)) {
          if (eqIdx < 0) i++;
          continue;
        }
      }
      if (rest[i].startsWith("-")) {
        console.error(`rea-games: unknown option "${rest[i]}"`);
        process.exitCode = 2;
        return;
      }
    }
  }
  if (cmd === "list") {
    if (rest.length > 0) {
      console.error(`rea-games: list takes no arguments, got: ${rest.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    let hadError = false;
    const games = listGames(root);
    const width = Math.max(12, ...games.map((g) => g.length + 1));
    for (const g of games) try {
      const { dir, meta } = loadGame(root, g);
      const original = meta.original?.repo ? `${meta.original.repo} (${meta.original.license ?? "unknown licence"})` : "unknown";
      console.log(`${g.padEnd(width)} original: ${original}  ports: ${Object.keys(meta.ports).join(", ") || "none"}  cases: ${caseFiles(dir).length}`);
    } catch (e) { hadError = true; console.error((e as Error).message); }
    if (hadError) process.exitCode = 1;
    return;
  }
  if (cmd === "new") {
    if (!rest[0]) {
      console.error("usage: rea-games new <game>   (lowercase letters, digits and dashes)");
      process.exitCode = 2;
      return;
    }
    if (rest.length > 1) {
      console.error(`rea-games: new takes one game, got: ${rest.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    console.log("created", scaffold(root, rest[0]));
    return;
  }
  if (cmd === "record") {
    if (!rest[0] || rest[0] === "all") {
      console.error(`usage: rea-games record <game>   (games: ${listGames(root).join(", ")})`);
      process.exitCode = 2;
      return;
    }
    if (rest.length > 1) {
      console.error(`rea-games: record takes one game, got: ${rest.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    const g = rest[0];
    const { dir, meta } = loadGame(root, g);
    if (typeof meta.record !== "string" || !meta.record) {
      console.error(`games/${g}/game.json has no "record" (the recorder file, such as "record.mjs")`);
      process.exitCode = 1;
      return;
    }
    const recorderPath = path.join(dir, meta.record);
    const rel = `games/${g}/${meta.record}`;
    if (!fs.existsSync(recorderPath)) {
      console.error(`${rel} does not exist (the "record" entry in games/${g}/game.json)`);
      process.exitCode = 1;
      return;
    }
    let mod;
    try {
      mod = await import(pathToFileURL(recorderPath).href);
    } catch (error) {
      const e = error as Error;
      const url = pathToFileURL(recorderPath).href;
      const escapedUrl = url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      let lineMatch = String(e?.stack || "").match(new RegExp(`${escapedUrl}:(\\d+)`));
      if (!lineMatch && e instanceof SyntaxError) {
        const c = spawnSync(process.execPath, ["--check", recorderPath], { encoding: "utf8" });
        lineMatch = (c.stderr ?? "").split("\n")[0].match(/:(\d+)$/);
      }
      const line = lineMatch ? `:${lineMatch[1]}` : "";
      const detail = e?.name && e?.message ? `${e.name}: ${e.message}` : (e?.message ?? String(e));
      console.error(`${rel}${line}: ${detail}`);
      process.exitCode = 1;
      return;
    }
    if (typeof mod.record !== "function") {
      console.error(`games/${g}/${meta.record} does not export a record() function`);
      process.exitCode = 1;
      return;
    }
    const before = snapshotCases(dir);
    const result = await mod.record();
    const dropped = removeStaleCases(dir, before); // packed copies, and cases it no longer writes, would go stale
    if (result === undefined) {
      const count = caseFiles(dir).length;
      console.log(`recorded ${g}: ${count} ${count === 1 ? "case" : "cases"}`);
    } else {
      console.log(`recorded ${g}:`, result);
    }
    if (dropped.length) console.log(`removed cases the recorder no longer writes: ${dropped.join(", ")}`);
    return;
  }
  if (cmd === "inspect") {
    const asJson = rest.includes("--json");
    const positional = rest.filter((a) => a !== "--json");
    if (positional.length === 0 || positional[0] === "all") {
      console.error(`usage: rea-games inspect <game> [--json]   (games: ${listGames(root).join(", ")})`);
      process.exitCode = 2;
      return;
    }
    if (positional.length > 1) {
      console.error(`rea-games: inspect takes one game, got: ${positional.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    const report = inspectGame(root, positional[0]);
    console.log(asJson ? JSON.stringify(report, null, 2) : formatInspectReport(report));
    return;
  }
  if (cmd === "build") {
    const positional: string[] = [];
    let port: string | undefined;
    let model: string | undefined;
    let baseUrl: string | undefined;
    let maxTurns: number | undefined;
    let maxTokens: number | undefined;
    let trajectoryPath: string | undefined;
    let dryRun = false;
    let mutate = false;

    const readVal = (flag: string, arg: string, idx: number): [string, number] => {
      if (arg.includes("=")) return [arg.slice(arg.indexOf("=") + 1), idx];
      const next = rest[idx + 1];
      if (!next || next.startsWith("-")) throw new Error(`${flag} needs a value`);
      return [next, idx + 1];
    };

    try {
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === "--dry-run") { dryRun = true; continue; }
        if (a === "--mutate") { mutate = true; continue; }
        if (a === "--port" || a.startsWith("--port=")) { [port, i] = readVal("--port", a, i); continue; }
        if (a === "--model" || a.startsWith("--model=")) { [model, i] = readVal("--model", a, i); continue; }
        if (a === "--base-url" || a.startsWith("--base-url=")) { [baseUrl, i] = readVal("--base-url", a, i); continue; }
        if (a === "--trajectory" || a.startsWith("--trajectory=")) { [trajectoryPath, i] = readVal("--trajectory", a, i); continue; }
        if (a === "--max-turns" || a.startsWith("--max-turns=")) {
          let raw: string; [raw, i] = readVal("--max-turns", a, i);
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 1) throw new Error(`--max-turns must be a positive integer, got ${JSON.stringify(raw)}`);
          maxTurns = n;
          continue;
        }
        if (a === "--max-tokens" || a.startsWith("--max-tokens=")) {
          let raw: string; [raw, i] = readVal("--max-tokens", a, i);
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 256) throw new Error(`--max-tokens must be an integer >= 256, got ${JSON.stringify(raw)}`);
          maxTokens = n;
          continue;
        }
        positional.push(a);
      }
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 2;
      return;
    }

    if (positional.length === 0 || positional[0] === "all") {
      console.error(`usage: rea-games build <game> [--port web] [--model <id>] [--base-url <url>] [--dry-run]   (games: ${listGames(root).join(", ")})`);
      process.exitCode = 2;
      return;
    }
    if (positional.length > 1) {
      console.error(`rea-games: build takes one game, got: ${positional.join(" ")}`);
      process.exitCode = 2;
      return;
    }

    const res = await runReaBuild({
      root,
      game: positional[0],
      port,
      model,
      baseUrl,
      maxTurns,
      maxTokens,
      trajectoryPath,
      dryRun,
      mutate,
      log: console.log,
    });
    if (!res.dryRun && !res.passed) {
      console.error(res.summary);
      process.exitCode = 1;
    }
    return;
  }
  if (cmd === "mutate") {
    const positional: string[] = [];
    let port: string | undefined;
    let count: number | undefined;
    const readVal = (flag: string, arg: string, idx: number): [string, number] => {
      if (arg.includes("=")) return [arg.slice(arg.indexOf("=") + 1), idx];
      const next = rest[idx + 1];
      if (!next || next.startsWith("-")) throw new Error(`${flag} needs a value`);
      return [next, idx + 1];
    };
    try {
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === "--port" || a.startsWith("--port=")) { [port, i] = readVal("--port", a, i); continue; }
        if (a === "--count" || a.startsWith("--count=")) {
          let raw: string; [raw, i] = readVal("--count", a, i);
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 1) throw new Error(`--count must be a positive integer, got ${JSON.stringify(raw)}`);
          count = n;
          continue;
        }
        positional.push(a);
      }
    } catch (e) {
      console.error((e as Error).message);
      process.exitCode = 2;
      return;
    }
    if (positional.length === 0 || positional[0] === "all") {
      console.error(`usage: rea-games mutate <game> [--port web] [--count ${DEFAULT_MUTANT_COUNT}]   (games: ${listGames(root).join(", ")})`);
      process.exitCode = 2;
      return;
    }
    if (positional.length > 1) {
      console.error(`rea-games: mutate takes one game, got: ${positional.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    const res = runMutate({ root, game: positional[0], port, count, log: console.log });
    if (res.killed === 0) process.exitCode = 1;
    return;
  }
  if (cmd === "pack") {
    if (rest.length > 1) {
      console.error(`rea-games: pack takes one game (or all), got: ${rest.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    let hadError = false;
    for (const g of rest.length === 0 || rest[0] === "all" ? listGames(root) : [rest[0]]) {
      try {
        console.log(packLine(g, packCases(root, g)));
      } catch (e) {
        hadError = true;
        console.error((e as Error).message);
      }
    }
    if (hadError) process.exitCode = 1;
    return;
  }
  if (cmd === "verify") {
    const positional = [];
    const ports = [];
    let portMissing = false;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === "--port" || a.startsWith("--port=")) {
        const v = a === "--port" ? rest[++i] : a.slice("--port=".length);
        if (v && !v.startsWith("-")) ports.push(v);
        else portMissing = true;
      } else positional.push(a);
    }
    if (positional.length > 1) {
      console.error(`rea-games: verify takes one game (or all), got: ${positional.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    if (ports.length > 1) {
      console.error(`rea-games: verify takes one --port, got: ${ports.join(" ")}`);
      process.exitCode = 2;
      return;
    }
    const game = positional.length === 0 ? "all" : positional[0];
    if (portMissing) {
      let detail = "";
      if (game === "all") {
        const allPorts = new Set<string>();
        for (const g of listGames(root)) {
          try {
            for (const p of Object.keys(loadGame(root, g).meta.ports)) allPorts.add(p);
          } catch {}
        }
        if (allPorts.size > 0) detail = ` (ports: ${[...allPorts].sort().join(", ")})`;
      } else if (listGames(root).includes(game)) {
        try {
          const known = loadGame(root, game).meta.ports;
          detail = ` (${game} has: ${Object.keys(known).join(", ") || "none"})`;
        } catch {}
      }
      console.error(`--port needs a value${detail}`);
      process.exitCode = 2;
      return;
    }
    const portName = ports[0] ?? null;
    const names = game === "all" ? listGames(root) : [game];
    if (names.length === 0) {
      console.error("no games found in games/");
      process.exitCode = 1;
      return;
    }
    const results = verifyGames(root, names, portName, console.log, { skipMissing: game === "all" });
    if (results.length > 1 || (game === "all" && results.some((r) => r.error))) {
      console.log(["", "summary", ...summaryLines(results).map((l) => "  " + l)].join("\n"));
    }
    if (results.length && results.every((r) => r.skipped)) console.error(`no game has a "${portName}" port`);
    process.exitCode = results.some((r) => r.error || r.failures.length) || results.every((r) => r.skipped) ? 1 : 0;
    return;
  }
  console.error(`rea-games: unknown command "${cmd}"\n`);
  console.error(help);
  process.exitCode = 2;
}
// A failed record can leave a browser or a server open, so a failure still ends the process, once what was printed is written.
main().catch((e) => {
  process.exitCode = 1;
  process.stdout.write("", () => process.stderr.write(`${e?.message ?? String(e)}\n`, () => process.exit()));
});
