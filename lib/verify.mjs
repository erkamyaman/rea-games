// Runs a port over every recorded case and compares its trace with the original's.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { firstDiff } from "./compare.mjs";
import { isValidGameName, suggestGameName } from "./scaffold.mjs";

export function loadGame(root, name) {
  const dir = path.join(root, "games", name);
  const gameJson = path.join(dir, "game.json");
  if (!fs.existsSync(gameJson)) {
    const games = listGames(root);
    const suggestion = suggestGameName(name);
    const hint = isValidGameName(name)
      ? `Create one with: rea-games new ${name}`
      : suggestion && games.includes(suggestion)
        ? `Did you mean ${suggestion}?`
        : "Game names are lowercase letters, digits and dashes.";
    throw new Error(`no game "${name}" (games: ${games.join(", ")}). ${hint}`);
  }
  const raw = fs.readFileSync(gameJson, "utf8");
  const rel = path.relative(root, gameJson).split(path.sep).join("/");
  let meta;
  try {
    meta = JSON.parse(raw);
  } catch (e) {
    throw new Error(`${rel} is not valid JSON: ${e.message}`);
  }
  if (typeof meta?.ports !== "object" || meta.ports === null || Array.isArray(meta.ports)) throw new Error(`${rel} has no "ports" object`);
  return { dir, meta };
}

export function listGames(root) {
  return fs.readdirSync(path.join(root, "games")).filter((n) => fs.existsSync(path.join(root, "games", n, "game.json"))).sort();
}

const isCaseFile = (f) => !f.startsWith(".") && (f.endsWith(".json") || f.endsWith(".json.gz"));

function twoCopies(dir, f) {
  const name = path.basename(dir);
  return `games/${name}/cases holds ${f} twice (${f} and ${f}.gz); delete the stale copy ("rea-games pack ${name}" does it when they are identical) or run: rea-games record ${name}`;
}

function assertNoPendingSwap(dir) {
  const cd = path.join(dir, "cases");
  for (const f of fs.readdirSync(cd)) {
    if (f.startsWith(".record-") && fs.existsSync(path.join(cd, f, ".commit"))) {
      const name = path.basename(dir);
      throw new Error(`games/${name}/cases holds an interrupted record (${f}): some cases may be missing or from another recording; run: rea-games record ${name}`);
    }
  }
}

// The case files of a game, sorted: .json, or .json.gz once packed (`rea-games pack`) to keep the repository small.
// Names that start with a dot (a recorder's `.record-*` staging folder) are not cases. A case that is stored both
// ways is an interrupted record or pack, and which copy is current is not known, so that is an error.
export function caseFiles(dir) {
  const cd = path.join(dir, "cases");
  if (!fs.existsSync(cd)) return [];
  assertNoPendingSwap(dir);
  const files = fs.readdirSync(cd).filter(isCaseFile).sort();
  const names = new Set(files);
  for (const f of files) if (f.endsWith(".json") && names.has(f + ".gz")) throw new Error(twoCopies(dir, f));
  return files;
}

// What each case file in the folder looks like now, to tell after a record which ones it did not write.
export function snapshotCases(dir) {
  const cd = path.join(dir, "cases");
  const files = fs.existsSync(cd) ? fs.readdirSync(cd).filter(isCaseFile) : [];
  return new Map(files.map((f) => {
    const st = fs.statSync(path.join(cd, f));
    return [f, `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`];
  }));
}

// Removes the case files that are still as `before` saw them: the recorder did not write them, so they belong to an
// earlier recording (packed copies, cases it no longer records). Returns the names of the cases that have no file
// left, that is, the ones the recorder dropped.
export function removeStaleCases(dir, before) {
  const cd = path.join(dir, "cases");
  const after = snapshotCases(dir);
  const removed = [...before].filter(([f, signature]) => after.get(f) === signature).map(([f]) => f);
  for (const f of removed) fs.rmSync(path.join(cd, f), { force: true });
  const kept = new Set([...after.keys()].filter((f) => !removed.includes(f)));
  const dropped = removed.map((f) => f.replace(/\.gz$/, "")).filter((n) => !kept.has(n) && !kept.has(n + ".gz"));
  return [...new Set(dropped)].sort();
}

export function loadCases(dir) {
  const cd = path.join(dir, "cases");
  return caseFiles(dir).map((f) => {
    try {
      const buf = fs.readFileSync(path.join(cd, f));
      return { file: f.replace(/\.gz$/, ""), raw: (f.endsWith(".gz") ? zlib.gunzipSync(buf) : buf).toString("utf8") };
    } catch (e) {
      // a case that cannot be read is reported by its file name, not by failing the whole port
      return { file: f, readError: e.message };
    }
  });
}

// What went wrong, from a crashed port's stderr. Node ends an uncaught error with its stack, a blank
// line and `Node.js vNN`. Blank lines, that version line, and Rust's standard backtrace hint are
// dropped. The reason starts at the last message line (not indented, and not the `}` that closes
// an error's properties). If a stack follows it, the reason is the line where that error begins and
// the stack's first frame (where it was thrown). A message may go on in more lines, indented or not,
// before its stack, so the error's first line (`Error: ...`, `TypeError: ...`, `AssertionError
// [ERR_ASSERTION]: ...`) is looked for going up from the message line, never past an earlier stack;
// without one it is the message line. Otherwise (a Rust panic, text printed after a logged error) it
// is the last two lines, so an error logged earlier never hides the one that ended the port.
export function crashReason(stderr) {
  const rustHint = /^note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\r?$/;
  const lines = (stderr || "").replace(/\u001b\[[0-9;]*m/g, "").split("\n")
    .filter((l) => l.trim() && !/^Node\.js v\d/.test(l) && !rustHint.test(l));
  let i = lines.length - 1;
  while (i >= 0 && (/^\s/.test(lines[i]) || lines[i].trim() === "}")) i--;
  const frame = i >= 0 ? lines.slice(i + 1).find((l) => /^\s+at /.test(l)) : undefined;
  return (frame ? [errorLine(lines, i), frame] : lines.slice(-2)).map((l) => l.trim()).join(" | ");
}

// How much of a port's plain-text output verify quotes when the output is not JSON.
const OUTPUT_SNIPPET_CHARS = 80;

// What the port printed, on one line: the first non-blank line, cut to OUTPUT_SNIPPET_CHARS.
function outputSnippet(stdout) {
  const first = stdout.split("\n").map((l) => l.trim()).find(Boolean);
  if (first === undefined) return "(no output)";
  return JSON.stringify(first.length > OUTPUT_SNIPPET_CHARS ? `${first.slice(0, OUTPUT_SNIPPET_CHARS)}...` : first);
}

function portOutputProblem(out) {
  if (!out || typeof out !== "object" || Array.isArray(out)) return 'port output is not an object with "trace" and "tapeUsed"';
  if (!Array.isArray(out.trace)) return 'port output has no "trace" array';
  if (!Number.isInteger(out.tapeUsed) || out.tapeUsed < 0) return 'port output has no "tapeUsed" number';
  return null;
}

function caseProblem(c) {
  if (!c || typeof c !== "object" || Array.isArray(c)) return 'it is not an object with "inputs", "tape" and "trace"';
  for (const key of ["inputs", "tape", "trace"]) if (!Array.isArray(c[key])) return `no "${key}" array`;
  if (c.trace.length === 0) return '"trace" is empty; it starts with the state before the first input';
  return null;
}

function errorLine(lines, i) {
  for (let j = i; j >= 0 && !/^\s+at /.test(lines[j]); j--) if (/^\w*Error( \[\w+\])?:/.test(lines[j])) return lines[j];
  return lines[i];
}

// `timeout` (ms) and `maxBuffer` (bytes) bound one run of the port on one case.
export function verifyPort(root, name, portName, log = console.log, { timeout = 120000, maxBuffer = 1 << 29 } = {}) {
  const { dir, meta } = loadGame(root, name);
  const hasPort = Object.hasOwn(meta.ports, portName);
  const port = hasPort ? meta.ports[portName] : undefined;
  if (!hasPort) throw new Error(`${name} has no port "${portName}" (has: ${Object.keys(meta.ports).join(", ") || "none"})`);
  const rel = path.relative(root, path.join(dir, "game.json")).split(path.sep).join("/");
  if (!port || typeof port !== "object" || Array.isArray(port)) {
    const kind = port === null ? "null" : Array.isArray(port) ? "an array" : typeof port;
    throw new Error(`the ${portName} port in ${rel} is ${kind}, not an object such as { "cmd": ["node", "ports/web/run.mjs"] }`);
  }
  if (!Array.isArray(port.cmd) || port.cmd.length === 0) {
    throw new Error(`the ${portName} port in ${rel} has no "cmd" (the command verify runs, a non-empty array such as ["node", "ports/web/run.mjs"])`);
  }
  if (!port.cmd.every((a) => typeof a === "string")) {
    throw new Error(`the ${portName} port in ${rel} has a "cmd" that is not a non-empty array of strings, such as ["node", "ports/web/run.mjs"]`);
  }
  if (port.cmd[0] === "") {
    throw new Error(`the ${portName} port in ${rel} has a "cmd" whose program (the first entry) is empty`);
  }
  if (port.build !== undefined && (!Array.isArray(port.build) || port.build.length === 0 || !port.build.every((a) => typeof a === "string"))) {
    throw new Error(`the ${portName} port in ${rel} has a "build" that is not a non-empty array of strings, such as ["cargo", "build", "--release"]`);
  }
  if (port.build && port.build[0] === "") {
    throw new Error(`the ${portName} port in ${rel} has a "build" whose program (the first entry) is empty`);
  }
  const cases = loadCases(dir);
  if (cases.length === 0) throw new Error(`no recorded cases in games/${name}/cases; run: rea-games record ${name}`);
  if (port.build) {
    const b = spawnSync(port.build[0], port.build.slice(1), { cwd: dir, stdio: ["ignore", "inherit", "inherit"] });
    if (b.error?.code === "ENOENT") {
      const hints = { cargo: " (install Rust from https://rustup.rs)", dotnet: " (install the .NET 10 SDK from https://dot.net)" };
      const hint = hints[port.build[0]] ?? "";
      throw new Error(`build of ${name}/${portName} failed: ${port.build[0]} not found${hint}`);
    }
    if (b.error?.code === "EACCES") {
      throw new Error(`build of ${name}/${portName} failed: ${port.build[0]} cannot be run (not an executable file)`);
    }
    if (b.status !== 0) {
      const detail = b.signal ? `${port.build[0]} was killed by ${b.signal}` : `${port.build[0]} exited ${b.status}`;
      throw new Error(`build of ${name}/${portName} failed: ${detail}`);
    }
  }
  let passed = 0, inputs = 0, frames = 0;
  const failures = [];
  for (const { file, raw, readError } of cases) {
    if (readError) {
      const problem = `cannot read the case (${readError})`;
      failures.push({ file, problem });
      log(`  FAIL ${file}: ${problem}`);
      continue;
    }
    let c, caseError;
    try {
      c = JSON.parse(raw);
      caseError = caseProblem(c);
    } catch (e) {
      caseError = e.message;
    }
    if (caseError) {
      const problem = `cannot read the case (${caseError})`;
      failures.push({ file, problem });
      log(`  FAIL ${file}: ${problem}`);
      continue;
    }
    // The port gets the inputs it must play, never the trace it is checked against.
    // Otherwise a port that echoes the recorded trace passes every case.
    const { trace: _recordedTrace, ...portCase } = c;
    const portInput = JSON.stringify(portCase);
    // `godot` means the binary in $REA_GODOT when set, so a download outside PATH works; a relative path is
    // meant from the directory verify was run in, not from the game's folder
    const godot = process.env.REA_GODOT;
    const exe = port.cmd[0] === "godot" && godot ? (godot.includes("/") || godot.includes(path.sep) ? path.resolve(godot) : godot) : port.cmd[0];
    // A hung port fails the case, not the run: it is killed (SIGTERM can be ignored), with the helpers it started,
    // which is why it runs in a process group of its own.
    const r = spawnSync(exe, port.cmd.slice(1), { cwd: dir, input: portInput, maxBuffer, encoding: "utf8", timeout, killSignal: "SIGKILL", detached: process.platform !== "win32" });
    if (r.pid && (r.error?.code === "ETIMEDOUT" || r.error?.code === "ENOBUFS") && process.platform !== "win32") {
      try { process.kill(-r.pid, "SIGKILL"); } catch { /* nothing of the group is left */ }
    }
    let problem = null;
    if (r.error?.code === "ENOENT") problem = `${exe} not found${port.cmd[0] === "godot" ? " (install Godot 4.4 or set REA_GODOT to the binary)" : ""}`;
    else if (r.error?.code === "EACCES") problem = `${exe} cannot be run (not an executable file${port.cmd[0] === "godot" ? "; set REA_GODOT to the Godot 4.4 binary" : ""})`;
    else if (r.error?.code === "ETIMEDOUT") problem = `port did not finish within ${+(timeout / 1000).toFixed(1)} s`;
    else if (r.error?.code === "ENOBUFS") problem = `port printed more than ${maxBuffer} bytes`;
    else if (r.status !== 0) {
      if (r.signal) problem = `port was killed by ${r.signal}`;
      else {
        const reason = crashReason(r.stderr);
        problem = reason ? `port exited ${r.status}: ${reason}` : `port exited ${r.status} (nothing on stderr)`;
      }
    }
    else {
      let out;
      // Engines print a banner before the program's output, so the result starts at the first line
      // that starts with "{". It is that one line, or, when printed with indentation
      // (`JSON.stringify(out, null, 2)`), everything from that line on (#199).
      const lines = r.stdout.split("\n");
      const start = lines.findIndex((l) => l.startsWith("{"));
      const tries = start === -1 ? [r.stdout] : [lines[start], lines.slice(start).join("\n")];
      let parsed = false, parseError;
      for (const text of tries) {
        try { out = JSON.parse(text); parsed = true; break; } catch (e) { parseError = e; /* try the next reading */ }
      }
      if (!parsed) {
        const detail = start === -1 ? `: ${outputSnippet(r.stdout)}` : ` (${parseError.message.replace(/\s+/g, " ")})`;
        problem = `port printed something that is not JSON${detail}`;
      }
      if (!problem) {
        problem = portOutputProblem(out);
        if (!problem) {
          const d = firstDiff(c.trace, out.trace, "trace");
          if (d) problem = `trace differs at ${d}`;
          else if (out.tapeUsed !== c.tape.length) problem = `used ${out.tapeUsed} of the ${c.tape.length} recorded random numbers`;
        }
      }
    }
    if (problem) { failures.push({ file, problem }); log(`  FAIL ${file}: ${problem}`); if (r.error?.code === "ENOENT" || r.error?.code === "EACCES") break; }
    else { passed++; inputs += c.inputs.length; frames += c.trace.length; log(`  ok   ${file}  (${c.inputs.length} inputs)`); }
  }
  return { name, port: portName, cases: cases.length, passed, inputs, frames, failures };
}

// Verifies every port of each game (or only `portName`), one after the other. A port that cannot
// run (its build fails, or the game has no such port) is that port's failure, with the reason in
// `error`; the next port and game still run. With `skipMissing` (the default for more than one game), a game
// without `portName` is skipped instead.
export function verifyGames(root, names, portName, log = console.log, { skipMissing = names.length > 1, ...limits } = {}) {
  const results = [];
  for (const g of names) {
    let meta;
    try {
      ({ meta } = loadGame(root, g));
    } catch (e) {
      if (names.length === 1 && !skipMissing) throw e;
      log(`${g}\n  FAIL ${e.message}`);
      results.push({ name: g, port: null, cases: 0, passed: 0, inputs: 0, frames: 0, failures: [], error: e.message });
      continue;
    }
    if (portName && skipMissing && !Object.hasOwn(meta.ports, portName)) {
      log(`${g} / ${portName}\n  => skipped, no ${portName} port`);
      results.push({ name: g, port: portName, cases: 0, passed: 0, inputs: 0, frames: 0, failures: [], skipped: true });
      continue;
    }
    if (!portName && Object.keys(meta.ports).length === 0) {
      const msg = `games/${g}/game.json has no ports; add one such as "web": { "cmd": ["node", "ports/web/run.mjs"] }`;
      log(`${g}\n  FAIL ${msg}`);
      results.push({ name: g, port: null, cases: 0, passed: 0, inputs: 0, frames: 0, failures: [], error: msg });
      continue;
    }
    for (const p of portName ? [portName] : Object.keys(meta.ports)) {
      log(`${g} / ${p}`);
      let r;
      try {
        r = verifyPort(root, g, p, log, limits);
        log(`  => ${r.passed}/${r.cases} cases identical, ${r.inputs} inputs, ${r.frames} recorded states`);
      } catch (e) {
        r = { name: g, port: p, cases: 0, passed: 0, inputs: 0, frames: 0, failures: [], error: e.message };
        log(`  FAIL ${e.message}`);
      }
      results.push(r);
    }
  }
  return results;
}

// One line per game and port, for the end of a run; a port that failed starts with FAIL.
export function summaryLines(results) {
  const labels = results.map((r) => r.port ? `${r.name} / ${r.port}` : r.name);
  const width = Math.max(0, ...labels.map((l) => l.length)) + 2;
  return results.map((r, i) => {
    if (r.skipped) return `${labels[i].padEnd(width)}=> skipped, no ${r.port} port`;
    const counts = `${r.passed}/${r.cases} cases identical, ${r.inputs} inputs, ${r.frames} recorded states`;
    return `${labels[i].padEnd(width)}=> ${r.error ? `FAIL ${r.error}` : r.failures.length ? `FAIL ${counts}` : counts}`;
  });
}

// Gzips every plain .json case; packed counts the files gzipped now, alreadyPacked the .json.gz ones found as they were.
// A .json that is next to a .json.gz holding the same bytes is what a pack leaves when it stops after the gzip: it is
// deleted (`repaired` counts them, and is only there when there were some). One that differs is not decided here.
export function packCases(root, name) {
  const { dir } = loadGame(root, name);
  const cd = path.join(dir, "cases");
  if (!fs.existsSync(cd)) throw new Error(`${name} has no cases yet; run: rea-games record ${name}`);
  assertNoPendingSwap(dir);
  const files = fs.readdirSync(cd).filter(isCaseFile);
  const gz = files.filter((x) => x.endsWith(".json.gz"));
  const plain = files.filter((x) => x.endsWith(".json"));
  const same = (f) => {
    try {
      return fs.readFileSync(path.join(cd, f)).equals(zlib.gunzipSync(fs.readFileSync(path.join(cd, f + ".gz"))));
    } catch {
      return false;
    }
  };
  const twice = plain.filter((f) => gz.includes(f + ".gz"));
  for (const f of twice) if (!same(f)) throw new Error(twoCopies(dir, f));
  for (const f of twice) fs.unlinkSync(path.join(cd, f));
  let before = 0, after = 0, packed = 0;
  for (const f of plain.filter((x) => !twice.includes(x))) {
    const buf = fs.readFileSync(path.join(cd, f));
    const out = zlib.gzipSync(buf, { level: 9 });
    const tmp = path.join(cd, `.${f}.gz.tmp`); // a name the loader ignores, so a stop in the middle of the write leaves no half-written case
    try {
      fs.writeFileSync(tmp, out);
      fs.renameSync(tmp, path.join(cd, f + ".gz"));
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
    fs.unlinkSync(path.join(cd, f));
    before += buf.length; after += out.length; packed++;
  }
  return { packed, alreadyPacked: gz.length, before, after, ...(twice.length ? { repaired: twice.length } : {}) };
}

// Bytes as MB, or as KB below 0.1 MB so small games do not all read "0.0 MB".
export function formatSize(bytes) {
  return bytes < 1e5 ? `${(bytes / 1e3).toFixed(1)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

// One line of `rea-games pack` output for a packCases result.
export function packLine(name, r) {
  const cases = (n) => `${n} case${n === 1 ? "" : "s"}`;
  const repaired = r.repaired ? `; removed ${r.repaired} leftover .json that matched its .json.gz` : "";
  if (!r.packed) return `${name}: ${r.alreadyPacked ? `already packed (${cases(r.alreadyPacked)})` : "no cases to pack"}${repaired}`;
  const also = r.alreadyPacked ? `, ${r.alreadyPacked} already packed` : "";
  return `${name}: ${formatSize(r.before)} -> ${formatSize(r.after)} (${cases(r.packed)} packed${also})${repaired}`;
}
