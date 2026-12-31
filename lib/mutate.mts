// `rea-games mutate <game>`: break a verified port on purpose in several isolated ways
// (constants, boundary comparisons, arithmetic signs) and prove `verify` catches each mutant
// with a trace difference rather than silently passing.
import fs from "node:fs";
import path from "node:path";
import { loadGame, verifyGames } from "./verify.mjs";

export const DEFAULT_MUTANT_COUNT = 5;

export interface MutantSpec {
  id: number;
  file: string;
  line: number;
  description: string;
  original: string;
  mutated: string;
}

export interface MutantOutcome {
  mutant: MutantSpec;
  killed: boolean;
  failedCases: number;
  totalCases: number;
  crashed: boolean;
  firstDiff: string;
}

export interface MutateResult {
  game: string;
  port: string;
  totalCases: number;
  killed: number;
  survived: number;
  outcomes: MutantOutcome[];
}

const SKIP_FILES = new Set(["run.mjs", "runner.mjs", "index.html", "favicon.png"]);
const LOGIC_EXTS = new Set([".mjs", ".js", ".ts", ".gd", ".cs", ".rs"]);

function findLogicFiles(portDir: string): string[] {
  if (!fs.existsSync(portDir)) return [];
  const out: string[] = [];
  const stack = [portDir];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === "target" || ent.name === "bin" || ent.name === "obj") continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (LOGIC_EXTS.has(path.extname(ent.name)) && !SKIP_FILES.has(ent.name)) {
        out.push(full);
      }
    }
  }
  return out.sort();
}

const MUTATION_RULES: Array<{
  label: (from: string, to: string) => string;
  match: RegExp;
  replace: (m: RegExpExecArray) => { from: string; to: string } | null;
}> = [
  {
    label: (a, b) => `constant ${a} -> ${b}`,
    match: /\b0\.9\b/,
    replace: () => ({ from: "0.9", to: "0.8" }),
  },
  {
    label: (a, b) => `constant ${a} -> ${b}`,
    match: /\b2048\b/,
    replace: () => ({ from: "2048", to: "4096" }),
  },
  {
    label: (a, b) => `comparison ${a} -> ${b}`,
    match: / <= /,
    replace: () => ({ from: " <= ", to: " < " }),
  },
  {
    label: (a, b) => `comparison ${a} -> ${b}`,
    match: / >= /,
    replace: () => ({ from: " >= ", to: " > " }),
  },
  {
    label: (a, b) => `constant ${a} -> ${b}`,
    match: /(?:[=:,(\[]\s*)(-?\d+\.\d+|\b[2-9]\d*\b)/,
    replace: (m) => {
      const raw = m[1];
      const num = Number(raw);
      if (!Number.isFinite(num)) return null;
      const next = raw.includes(".") ? Number((num * 0.9).toFixed(4)).toString() : String(num + 1);
      if (next === raw) return null;
      return { from: m[0], to: m[0].slice(0, m[0].length - raw.length) + next };
    },
  },
  {
    label: (a, b) => `operator ${a.trim()} -> ${b.trim()}`,
    match: / \+= /,
    replace: () => ({ from: " += ", to: " -= " }),
  },
];

export function discoverMutants(root: string, game: string, port: string, maxCount = DEFAULT_MUTANT_COUNT): MutantSpec[] {
  const portDir = path.join(root, "games", game, "ports", port);
  const files = findLogicFiles(portDir);
  const candidates: MutantSpec[] = [];
  const seenKey = new Set<string>();

  for (const file of files) {
    const rel = path.relative(root, file);
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("*") || trimmed.startsWith("import ") || trimmed.startsWith("export {")) {
        continue;
      }
      // Avoid mutating loop headers or array index bounds that trivially infinite-loop
      if (/^\s*(for|while)\s*\(/.test(line)) continue;
      for (const rule of MUTATION_RULES) {
        const m = rule.match.exec(line);
        if (!m) continue;
        const rep = rule.replace(m);
        if (!rep) continue;
        const key = `${rel}:${i + 1}`;
        if (seenKey.has(key)) continue;
        const mutatedLine = line.slice(0, m.index) + rep.to + line.slice(m.index + rep.from.length);
        if (mutatedLine === line) continue;
        seenKey.add(key);
        candidates.push({
          id: candidates.length + 1,
          file: rel,
          line: i + 1,
          description: rule.label(rep.from, rep.to),
          original: line,
          mutated: mutatedLine,
        });
        break;
      }
    }
  }

  // Spread selected mutants evenly across the file(s) for diverse coverage
  if (candidates.length <= maxCount) return candidates;
  const picked: MutantSpec[] = [];
  for (let k = 0; k < maxCount; k++) {
    const idx = Math.floor((k * candidates.length) / maxCount);
    picked.push({ ...candidates[idx], id: k + 1 });
  }
  return picked;
}

export function runMutate(opts: {
  root: string;
  game: string;
  port?: string;
  count?: number;
  log?: (line: string) => void;
}): MutateResult {
  const log = opts.log ?? console.log;
  const port = opts.port ?? "web";
  const count = opts.count ?? DEFAULT_MUTANT_COUNT;

  const { meta } = loadGame(opts.root, opts.game);
  if (!meta.ports?.[port]) {
    const known = Object.keys(meta.ports ?? {}).join(", ") || "none";
    throw new Error(`games/${opts.game}/game.json has no "${port}" port (available: ${known})`);
  }

  // 1. Confirm baseline passes before mutating
  const baseline = verifyGames(opts.root, [opts.game], port, () => {})[0];
  if (!baseline || baseline.error || baseline.failures.length > 0 || baseline.cases === 0) {
    throw new Error(`baseline verify failed for ${opts.game} / ${port}; fix the port before running mutate`);
  }

  const mutants = discoverMutants(opts.root, opts.game, port, count);
  if (mutants.length === 0) {
    throw new Error(`no mutation sites found under games/${opts.game}/ports/${port}`);
  }

  log(`mutating ${opts.game} / ${port} (${mutants.length} mutants across ${baseline.cases} recorded cases)`);
  const outcomes: MutantOutcome[] = [];

  for (const mut of mutants) {
    const absFile = path.join(opts.root, mut.file);
    const originalText = fs.readFileSync(absFile, "utf8");
    const lines = originalText.split("\n");
    const hasCR = lines[mut.line - 1]?.endsWith("\r");
    lines[mut.line - 1] = mut.mutated + (hasCR ? "\r" : "");

    let outcome: MutantOutcome;
    try {
      fs.writeFileSync(absFile, lines.join("\n"), "utf8");
      const res = verifyGames(opts.root, [opts.game], port, () => {})[0];
      const failedCases = res?.failures?.length ?? 0;
      const crashed = Boolean(res?.error) || (res?.failures ?? []).some((f) => /error|exited|timeout/i.test(f.problem));
      const killed = Boolean(res?.error) || failedCases > 0;
      const firstDiff = res?.error ?? res?.failures?.[0]?.problem ?? "";
      outcome = { mutant: mut, killed, failedCases, totalCases: baseline.cases, crashed, firstDiff };
    } finally {
      fs.writeFileSync(absFile, originalText, "utf8");
    }

    outcomes.push(outcome);
    const tag = outcome.killed ? "KILLED  " : "SURVIVED";
    log(`  [${mut.id}/${mutants.length}] ${tag} ${mut.file}:${mut.line} (${mut.description}) -> ${outcome.failedCases}/${outcome.totalCases} cases failed`);
  }

  const killed = outcomes.filter((o) => o.killed).length;
  const survived = outcomes.length - killed;
  log(`mutation summary: ${killed}/${outcomes.length} mutants killed (${Math.round((100 * killed) / outcomes.length)}%)`);
  return { game: opts.game, port, totalCases: baseline.cases, killed, survived, outcomes };
}
