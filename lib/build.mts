// `rea-games build <game>`: drive any OpenAI-compatible reasoning/coding model through
// the clean-room reverse-engineering loop: inspect dossier + original -> write GAME.md
// and port -> run `verify` -> iterate on first diff until every recorded case is identical.
import fs from "node:fs";
import path from "node:path";
import { loadGame, caseFiles, verifyGames } from "./verify.mjs";
import { runMutate } from "./mutate.mjs";
import { inspectGame, formatInspectReport } from "./inspect.mjs";

export const DEFAULT_MAX_TURNS = 24;
export const DEFAULT_MAX_TOKENS = 16384;
export const MAX_READ_CHARS = 28000;
export const MAX_VERIFY_CHARS = 8000;

export interface BuildOptions {
  root: string;
  game: string;
  port?: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  maxTurns?: number;
  maxTokens?: number;
  trajectoryPath?: string;
  dryRun?: boolean;
  mutate?: boolean;
  log?: (line: string) => void;
  fetchImpl?: typeof fetch;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  reasoning_content?: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface BuildResult {
  passed: boolean;
  turns: number;
  port: string;
  model: string;
  summary: string;
  dryRun?: boolean;
  trajectoryPath?: string;
}

export const BUILD_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "inspect_game",
      description: "Return the structured reverse-engineering dossier (state schema & bounds, input alphabet, RNG tape telemetry, and original RNG/timer hotspots).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_files",
      description: "List files inside originals/<game> or games/<game> (relative to repo root).",
      parameters: {
        type: "object",
        properties: {
          dir: { type: "string", description: "Relative directory path (e.g. 'originals/2048' or 'games/2048')." },
        },
        required: ["dir"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "read_file",
      description: "Read a text file inside originals/<game>, games/<game>, or docs/game-md.md with 1-based line numbers.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          start_line: { type: "integer" },
          end_line: { type: "integer" },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "write_file",
      description: "Write a file under games/<game>/ (e.g. GAME.md or ports/<port>/...). Cannot overwrite record.mjs, game.json, or cases/*.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "run_verify",
      description: "Run rea-games verify <game> --port <port> against all recorded cases and return exact diff output.",
      parameters: { type: "object", properties: {} },
    },
  },
];

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

// The real path a target names, following symlinks: path.resolve does not, but the fs calls
// below do, so a link inside the game folder could read or write outside it, or alias an
// oracle file (cases/, record.mjs) past its lexical check. A write target may not exist yet,
// and a link may dangle, so walk up to the nearest existing ancestor (resolving a dangling
// link by hand) and re-attach the rest.
function realTarget(target: string): string {
  let cur = target;
  const rest: string[] = [];
  for (let i = 0; i < 40; i++) {
    try {
      return path.join(fs.realpathSync(cur), ...rest);
    } catch { /* not there (yet): look at the parent, or through a dangling link */ }
    let st;
    try { st = fs.lstatSync(cur); } catch { st = undefined; }
    if (st?.isSymbolicLink()) {
      cur = path.resolve(path.dirname(cur), fs.readlinkSync(cur));
      continue;
    }
    const parent = path.dirname(cur);
    if (parent === cur) return path.join(cur, ...rest);
    rest.unshift(path.basename(cur));
    cur = parent;
  }
  // A symlink loop: name a path inside no allowed folder, so every check refuses it.
  return path.join(path.parse(target).root, ".symlink-loop", ...rest);
}

function walkFiles(baseDir: string, maxFiles = 200): string[] {
  const out: string[] = [];
  const stack = [baseDir];
  while (stack.length && out.length < maxFiles) {
    const cur = stack.pop()!;
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === ".git" || ent.name === "target") continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else out.push(full);
      if (out.length >= maxFiles) break;
    }
  }
  return out.sort();
}

export function createSandboxExecutor(root: string, game: string, port: string) {
  const resolvedRoot = path.resolve(root);
  const gameDir = path.resolve(resolvedRoot, "games", game);
  const origDir = path.resolve(resolvedRoot, "originals", game);
  const casesDir = path.resolve(gameDir, "cases");
  const specDoc = path.resolve(resolvedRoot, "docs", "game-md.md");
  const protectedFiles = new Set([
    path.resolve(gameDir, "record.mjs"),
    path.resolve(gameDir, "game.json"),
  ]);
  // The same boundaries as real paths, for judging a target that reaches them through a link.
  const realGameDir = realTarget(gameDir);
  const realOrigDir = realTarget(origDir);
  const realCasesDir = realTarget(casesDir);
  const realSpecDoc = realTarget(specDoc);
  const realProtectedFiles = new Set([...protectedFiles].map(realTarget));

  return function execTool(name: string, rawArgs: Record<string, unknown>): { output: string; verified: boolean } {
    if (name === "inspect_game") {
      try {
        return { output: formatInspectReport(inspectGame(resolvedRoot, game)), verified: false };
      } catch (e) {
        return { output: `Error: ${(e as Error).message}`, verified: false };
      }
    }

    if (name === "list_files") {
      const rel = String(rawArgs.dir ?? "");
      const target = path.resolve(resolvedRoot, rel);
      const real = realTarget(target);
      if ((!isInside(gameDir, target) && !isInside(origDir, target)) || (!isInside(realGameDir, real) && !isInside(realOrigDir, real))) {
        return { output: `Error: list_files only allowed inside games/${game} or originals/${game}`, verified: false };
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
        return { output: `Error: directory not found: ${rel}`, verified: false };
      }
      const files = walkFiles(target).map((f) => path.relative(resolvedRoot, f));
      return { output: files.join("\n") || "(empty)", verified: false };
    }

    if (name === "read_file") {
      const rel = String(rawArgs.path ?? "");
      const target = path.resolve(resolvedRoot, rel);
      const real = realTarget(target);
      const allowed = (isInside(gameDir, target) || isInside(origDir, target) || target === specDoc)
        && (isInside(realGameDir, real) || isInside(realOrigDir, real) || real === realSpecDoc);
      if (!allowed) {
        return { output: `Error: read_file only allowed inside games/${game}, originals/${game}, or docs/game-md.md`, verified: false };
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return { output: `Error: file not found: ${rel}`, verified: false };
      }
      if (target.endsWith(".gz")) {
        return { output: `Error: ${rel} is gzipped binary; read record.mjs or GAME.md instead of raw .json.gz traces`, verified: false };
      }
      const lines = fs.readFileSync(target, "utf8").split(/\r?\n/);
      const start = Math.max(1, Number(rawArgs.start_line ?? 1) || 1);
      const end = Math.min(lines.length, Number(rawArgs.end_line ?? lines.length) || lines.length);
      let out = lines.slice(start - 1, end).map((l, i) => `${start + i}: ${l}`).join("\n");
      if (out.length > MAX_READ_CHARS) out = out.slice(0, MAX_READ_CHARS) + "\n...[truncated]";
      return { output: out, verified: false };
    }

    if (name === "write_file") {
      const rel = String(rawArgs.path ?? "");
      const content = String(rawArgs.content ?? "");
      const target = path.resolve(resolvedRoot, rel);
      const real = realTarget(target);
      if (!isInside(gameDir, target) || target === gameDir || !isInside(realGameDir, real) || real === realGameDir) {
        return { output: `Error: write_file only allowed inside games/${game}/`, verified: false };
      }
      if (protectedFiles.has(target) || isInside(casesDir, target) || realProtectedFiles.has(real) || isInside(realCasesDir, real)) {
        return { output: `Error: refusing to overwrite verification oracle file: ${rel}`, verified: false };
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, "utf8");
      return { output: `Wrote ${Buffer.byteLength(content, "utf8")} bytes to ${path.relative(resolvedRoot, target)}`, verified: false };
    }

    if (name === "run_verify") {
      const lines: string[] = [];
      const results = verifyGames(resolvedRoot, [game], port, (l) => lines.push(l));
      const res = results[0];
      const passed = Boolean(res && !res.error && !res.skipped && res.failures.length === 0 && res.cases > 0);
      let out = lines.join("\n");
      if (res?.error) out += (out ? "\n" : "") + `ERROR: ${res.error}`;
      if (out.length > MAX_VERIFY_CHARS) out = out.slice(0, 5500) + "\n...[truncated]...\n" + out.slice(-2000);
      return { output: `verified=${passed}\n${out}`, verified: passed };
    }

    return { output: `Error: unknown tool "${name}"`, verified: false };
  };
}

export function buildSystemPrompt(game: string, port: string): string {
  return [
    `You are an expert clean-room game reverse engineer working inside rea-games.`,
    `Target game: "${game}", target port: "${port}".`,
    ``,
    `Your mission:`,
    `1. Call inspect_game() to get the recorded state schema, field bounds, input alphabet, RNG tape profile, and original source hotspots.`,
    `2. Inspect originals/${game} (if present), games/${game}/record.mjs, games/${game}/game.json, and docs/game-md.md.`,
    `3. Write a complete behavior specification in games/${game}/GAME.md covering constants, RNG tape order, step order of operations, quirks, and coverage.`,
    `4. Write a clean-room, deterministic "${port}" port under games/${game}/ports/${port}/ matching the exact trace schema and RNG tape consumption.`,
    `5. Call run_verify() to check every recorded case. When a diff appears, use the exact step index and field path to fix the port (never loosen comparisons or edit cases).`,
    `6. Stop once run_verify() reports verified=true (all recorded cases identical).`,
  ].join("\n");
}

function normalizeEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, "");
  return clean.endsWith("/chat/completions") ? clean : `${clean}/chat/completions`;
}

export async function runReaBuild(opts: BuildOptions): Promise<BuildResult> {
  const log = opts.log ?? console.log;
  const port = opts.port ?? "web";
  const model = opts.model ?? process.env.REA_MODEL ?? process.env.OPENAI_MODEL ?? "";
  const maxTurns = opts.maxTurns ?? DEFAULT_MAX_TURNS;
  const maxTokens = opts.maxTokens ?? DEFAULT_MAX_TOKENS;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;

  const { dir, meta } = loadGame(opts.root, opts.game);
  const cases = caseFiles(dir);
  if (cases.length === 0) {
    throw new Error(`games/${opts.game}/cases has no recorded cases; run "rea-games record ${opts.game}" first`);
  }
  if (!meta.ports?.[port]) {
    const known = Object.keys(meta.ports ?? {}).join(", ") || "none";
    throw new Error(`games/${opts.game}/game.json has no "${port}" port (available: ${known})`);
  }

  const baseUrl = opts.baseUrl ?? process.env.REA_BASE_URL ?? process.env.OPENAI_BASE_URL ?? "";
  const apiKey = opts.apiKey ?? process.env.REA_API_KEY ?? process.env.OPENAI_API_KEY ?? "";

  const systemPrompt = buildSystemPrompt(opts.game, port);
  const userPrompt = `Build and verify the "${port}" port for "${opts.game}" (${cases.length} recorded cases). Start by calling inspect_game() and listing files in games/${opts.game} and originals/${opts.game}.`;

  if (opts.dryRun) {
    const summary = `dry-run: game=${opts.game} port=${port} cases=${cases.length} model=${model || "(unset)"} endpoint=${baseUrl ? normalizeEndpoint(baseUrl) : "(unset)"} max_tokens=${maxTokens}`;
    log(summary);
    return { passed: false, turns: 0, port, model, summary, dryRun: true };
  }

  if (!baseUrl) {
    throw new Error("missing endpoint: pass --base-url <url> or set REA_BASE_URL / OPENAI_BASE_URL");
  }
  if (!model) {
    throw new Error("missing model: pass --model <id> or set REA_MODEL / OPENAI_MODEL");
  }
  if (!apiKey) {
    throw new Error("missing API key: set REA_API_KEY or OPENAI_API_KEY in the environment");
  }

  const execTool = createSandboxExecutor(opts.root, opts.game, port);
  const endpoint = normalizeEndpoint(baseUrl);
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  const writeTraj = (entry: Record<string, unknown>) => {
    if (!opts.trajectoryPath) return;
    fs.mkdirSync(path.dirname(opts.trajectoryPath), { recursive: true });
    fs.appendFileSync(opts.trajectoryPath, JSON.stringify(entry) + "\n", "utf8");
  };

  // Both ways to end green come here, so --mutate runs however the model stopped.
  const finish = (turn: number, summary: string): BuildResult => {
    log(`verified ${opts.game} / ${port} in ${turn} ${turn === 1 ? "turn" : "turns"}!`);
    if(opts.mutate) {
      runMutate({ root: opts.root, game: opts.game, port, log });
    }

    return { passed: true, turns: turn, port, model, summary, trajectoryPath: opts.trajectoryPath };
  };

  interface ChatCompletionResponse {
    choices?: Array<{ finish_reason?: string; message?: ChatMessage }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
  }

  for (let turn = 1; turn <= maxTurns; turn++) {
    const t0 = Date.now();
    let resData: ChatCompletionResponse | undefined;
    let lastErr: Error | null = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const resp = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages,
            tools: BUILD_TOOLS,
            tool_choice: "auto",
            max_tokens: maxTokens,
          }),
        });
        if (resp.status === 429 || resp.status >= 500) {
          const text = await resp.text();
          lastErr = new Error(`HTTP ${resp.status}: ${text.slice(0, 240)}`);
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 250 * attempt));
            continue;
          }
          throw lastErr;
        }
        if (!resp.ok) {
          const text = await resp.text();
          throw new Error(`HTTP ${resp.status}: ${text.slice(0, 300)}`);
        }
        resData = (await resp.json()) as ChatCompletionResponse;
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e as Error;
        if (attempt < 3 && /HTTP (429|5\d\d)|fetch failed|ECONNRESET/i.test(lastErr.message)) {
          await new Promise((r) => setTimeout(r, 250 * attempt));
          continue;
        }
        throw lastErr;
      }
    }

    const elapsedMs = Date.now() - t0;
    const choice = resData?.choices?.[0];
    const msg = choice?.message;
    if (!msg) throw new Error(`turn ${turn}: model returned no message`);

    const usage = resData?.usage ?? {};
    const toolCalls: ToolCall[] = msg.tool_calls ?? [];
    const finishReason = choice?.finish_reason ?? "";
    const reasoningLen = typeof msg.reasoning_content === "string" ? msg.reasoning_content.length : 0;
    const cachedTok = usage.prompt_tokens_details?.cached_tokens ?? 0;
    const cacheStr = usage.prompt_tokens && cachedTok ? ` cached=${Math.round((100 * cachedTok) / usage.prompt_tokens)}%` : "";

    log(`[turn ${turn}/${maxTurns}] ${elapsedMs}ms finish=${finishReason} tools=${toolCalls.length} prompt=${usage.prompt_tokens ?? "?"}${cacheStr} completion=${usage.completion_tokens ?? "?"}${reasoningLen ? ` reasoning_chars=${reasoningLen}` : ""}`);
    writeTraj({
      turn,
      elapsedMs,
      model,
      finishReason,
      usage,
      reasoningChars: reasoningLen,
      content: msg.content,
      toolCalls: toolCalls.map((tc) => ({ name: tc.function.name, arguments: tc.function.arguments })),
    });

    messages.push({
      role: "assistant",
      content: msg.content ?? "",
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
    });

    if (toolCalls.length === 0) {
      if (finishReason === "length" && !msg.content && reasoningLen > 0) {
        const hint = `Your previous response exhausted max_tokens=${maxTokens} during reasoning before emitting tool calls. Emit concise tool calls directly.`;
        log(`[turn ${turn}] warning: reasoning token budget cliff hit; nudging model`);
        messages.push({ role: "user", content: hint });
        continue;
      }
      // Run one final verification check in case the model wrote files and finished without calling run_verify
      const finalCheck = execTool("run_verify", {});
      if (finalCheck.verified) {
        return finish(turn, finalCheck.output);
      }
      messages.push({
        role: "user",
        content: `Verification is not green yet. Fix the first diff and call run_verify():\n${finalCheck.output}`,
      });
      continue;
    }

    for (const tc of toolCalls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      const { output, verified } = execTool(tc.function.name, parsedArgs);
      writeTraj({ turn, toolResult: tc.function.name, verified, outputPreview: output.slice(0, 600) });
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        name: tc.function.name,
        content: output,
      });
      if (verified) {
        return finish(turn, output);
      }
    }
  }

  return {
    passed: false,
    turns: maxTurns,
    port,
    model,
    summary: `did not reach 100% verified within ${maxTurns} turns`,
    trajectoryPath: opts.trajectoryPath,
  };
}
