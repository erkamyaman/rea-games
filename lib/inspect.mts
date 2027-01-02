// `rea-games inspect <game>`: extract a structured reverse-engineering dossier from
// recorded cases and (when present) originals/<game> — state schema with field bounds,
// input alphabet, RNG tape telemetry, and original source constants/randomness hotspots.
import fs from "node:fs";
import path from "node:path";
import { loadGame, loadCases } from "./verify.mjs";

export interface FieldStats {
  types: string[];
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  samples: string[];
}

export interface InspectReport {
  game: string;
  cases: number;
  totalInputs: number;
  totalStates: number;
  tape: {
    usesRng: boolean;
    totalDraws: number;
    minPerCase: number;
    maxPerCase: number;
  };
  inputs: {
    kinds: string[];
    keys: string[];
    dtMin?: number;
    dtMax?: number;
  };
  stateSchema: Record<string, FieldStats>;
  originalHotspots: {
    files: number;
    randomCalls: string[];
    timerCalls: string[];
  };
}

function recordField(map: Map<string, { types: Set<string>; min: number; max: number; hasNum: boolean; minLength?: number; maxLength?: number; samples: Set<string> }>, fieldPath: string, value: unknown, depth = 0): void {
  if (depth > 4) return;
  if (value === null) {
    let e = map.get(fieldPath);
    if (!e) { e = { types: new Set(), min: Infinity, max: -Infinity, hasNum: false, samples: new Set() }; map.set(fieldPath, e); }
    e.types.add("null");
    return;
  }
  if (Array.isArray(value)) {
    let e = map.get(fieldPath);
    if (!e) { e = { types: new Set(), min: Infinity, max: -Infinity, hasNum: false, samples: new Set() }; map.set(fieldPath, e); }
    e.types.add(`array(len)`);
    e.minLength = Math.min(e.minLength ?? Infinity, value.length);
    e.maxLength = Math.max(e.maxLength ?? -Infinity, value.length);
    for (const item of value) {
      recordField(map, `${fieldPath}[]`, item, depth + 1);
    }

    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      recordField(map, fieldPath ? `${fieldPath}.${k}` : k, v, depth + 1);
    }
    return;
  }
  let e = map.get(fieldPath);
  if (!e) { e = { types: new Set(), min: Infinity, max: -Infinity, hasNum: false, samples: new Set() }; map.set(fieldPath, e); }
  const t = typeof value;
  e.types.add(t);
  if (t === "number" && Number.isFinite(value as number)) {
    e.hasNum = true;
    if ((value as number) < e.min) e.min = value as number;
    if ((value as number) > e.max) e.max = value as number;
  } else if (e.samples.size < 6) {
    e.samples.add(String(value).slice(0, 40));
  }
}

function scanOriginalHotspots(origDir: string): { files: number; randomCalls: string[]; timerCalls: string[] } {
  const randomCalls: string[] = [];
  const timerCalls: string[] = [];
  if (!fs.existsSync(origDir)) return { files: 0, randomCalls, timerCalls };
  const codeExts = new Set([".js", ".mjs", ".ts", ".cjs", ".c", ".h", ".py", ".cs", ".gd"]);
  let files = 0;
  const stack = [origDir];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === ".git") continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) { stack.push(full); continue; }
      if (!codeExts.has(path.extname(ent.name))) continue;
      files++;
      const rel = path.relative(origDir, full);
      const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (randomCalls.length < 12 && /\bMath\.random\b|\brand\s*\(/.test(l)) {
          randomCalls.push(`${rel}:${i + 1}: ${l.trim().slice(0, 90)}`);
        }
        if (timerCalls.length < 12 && /\b(requestAnimationFrame|setInterval|setTimeout|performance\.now|Date\.now)\b/.test(l)) {
          timerCalls.push(`${rel}:${i + 1}: ${l.trim().slice(0, 90)}`);
        }
      }
    }
  }
  return { files, randomCalls, timerCalls };
}

export function inspectGame(root: string, game: string): InspectReport {
  const { dir } = loadGame(root, game);
  const cases = loadCases(dir);
  if (cases.length === 0) {
    throw new Error(`games/${game}/cases has no recorded cases; run "rea-games record ${game}" first`);
  }

  let totalInputs = 0;
  let totalStates = 0;
  let totalDraws = 0;
  let minPerCase = Infinity;
  let maxPerCase = 0;
  const inputKinds = new Set<string>();
  const inputKeys = new Set<string>();
  let dtMin = Infinity;
  let dtMax = -Infinity;

  const fieldMap = new Map<string, { types: Set<string>; min: number; max: number; hasNum: boolean; minLength?: number; maxLength?: number; samples: Set<string> }>();

  for (const c of cases) {
    if (!c.raw) continue;
    const data = JSON.parse(c.raw) as Record<string, unknown>;
    const inputs = Array.isArray(data.inputs) ? data.inputs : [];
    const trace = Array.isArray(data.trace) ? data.trace : [];
    const tape = Array.isArray(data.tape) ? data.tape : [];

    totalInputs += inputs.length;
    totalStates += trace.length;
    totalDraws += tape.length;
    if (tape.length < minPerCase) minPerCase = tape.length;
    if (tape.length > maxPerCase) maxPerCase = tape.length;

    for(const inp of inputs) {
      if (inp && typeof inp === "object" && !Array.isArray(inp)) {
        inputKinds.add("object");
        for (const [k, v] of Object.entries(inp as Record<string, unknown>)) {
          inputKeys.add(k);
          if (k === "dt" && typeof v === "number" && Number.isFinite(v)) {
            if (v < dtMin) dtMin = v;
            if (v > dtMax) dtMax = v;
          }
        }
      } else {
        inputKinds.add(typeof inp);
        if (inputKeys.size < 20) inputKeys.add(String(inp));
      }
    }

    // Every state: a peak can last one frame, and a skipped one gives wrong bounds.
    for(const state of trace) {
      recordField(fieldMap, "", state, 0);
    }
  }

  const stateSchema: Record<string, FieldStats> = {};
  for (const key of [...fieldMap.keys()].sort()) {
    const e = fieldMap.get(key)!;
    stateSchema[key] = {
      types: [...e.types].sort(),
      ...(e.hasNum ? { min: e.min, max: e.max } :
        e.minLength !== undefined ? { min: e.minLength, max: e.maxLength } : {}),
      ...(e.hasNum && e.minLength !== undefined ? { minLength: e.minLength, maxLength: e.maxLength } : {}),
      samples: [...e.samples],
    };
  }

  const originalHotspots = scanOriginalHotspots(path.join(root, "originals", game));

  return {
    game,
    cases: cases.length,
    totalInputs,
    totalStates,
    tape: {
      usesRng: totalDraws > 0,
      totalDraws,
      minPerCase: minPerCase === Infinity ? 0 : minPerCase,
      maxPerCase,
    },
    inputs: {
      kinds: [...inputKinds].sort(),
      keys: [...inputKeys].sort(),
      ...(dtMin !== Infinity ? { dtMin, dtMax } : {}),
    },
    stateSchema,
    originalHotspots,
  };
}

export function formatInspectReport(r: InspectReport): string {
  const lines: string[] = [
    `# ${r.game}: reverse-engineering dossier`,
    ``,
    `- Cases: ${r.cases} (${r.totalInputs} inputs, ${r.totalStates} recorded states)`,
    `- RNG tape: ${r.tape.usesRng ? `${r.tape.totalDraws} total draws (${r.tape.minPerCase}..${r.tape.maxPerCase} per case)` : "none (0 draws)"}`,
    `- Inputs: kinds=[${r.inputs.kinds.join(", ")}] keys=[${r.inputs.keys.slice(0, 16).join(", ")}]${r.inputs.dtMin !== undefined ? ` dt=${r.inputs.dtMin}..${r.inputs.dtMax}` : ""}`,
    ``,
    `## State schema & observed bounds`,
  ];
  for (const [k, s] of Object.entries(r.stateSchema)) {
    const range = s.min !== undefined ? ` range=${s.min}..${s.max}` : "";
    const length = s.minLength !== undefined ? ` length=${s.minLength}..${s.maxLength}` : "";
    const samp = s.samples.length ? ` samples=[${s.samples.join(", ")}]` : "";
    lines.push(`  - ${k || "(root)"}: ${s.types.join("|")}${range}${length}${samp}`);
  }
  if (r.originalHotspots.files > 0) {
    lines.push(``, `## Original source hotspots (${r.originalHotspots.files} code files)`);
    if (r.originalHotspots.randomCalls.length) {
      lines.push(`  RNG sites:`);
      for (const s of r.originalHotspots.randomCalls) lines.push(`    - ${s}`);
    }
    if (r.originalHotspots.timerCalls.length) {
      lines.push(`  Clock/loop sites:`);
      for (const s of r.originalHotspots.timerCalls) lines.push(`    - ${s}`);
    }
  }
  return lines.join("\n");
}
