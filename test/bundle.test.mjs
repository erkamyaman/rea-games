// Run with: npm test
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { bundleAll, bundleHtml, leftoverImport } from "../scripts/bundle.mjs";

const page = path.join(path.dirname(fileURLToPath(import.meta.url)), "../games/mines/ports/web/index.html");
const html = (indent) =>
  `<script type="module">\n${indent}import { COLS, ROWS } from "./mines.mjs";\n${indent}console.log(COLS, ROWS);\n</script>\n`;

test("an import at the start of a line is inlined", () => {
  const out = bundleHtml(html(""), page);
  assert.equal(leftoverImport(out), undefined);
  assert.match(out, /^const \{ COLS, ROWS \} = __mod0;$/m);
});

test("an import indented with spaces or tabs is inlined too", () => {
  for (const indent of ["    ", "\t", " \t "]) {
    const out = bundleHtml(html(indent), page);
    assert.equal(leftoverImport(out), undefined, JSON.stringify(indent));
    assert.match(out, /^[ \t]*const \{ COLS, ROWS \} = __mod0;$/m);
    assert.doesNotMatch(out, /<script type="module">/);
  }
});

test("an import with a trailing comment is inlined and keeps the comment", () => {
  for (const comment of ["// board size", "/* board size */"]) {
    const out = bundleHtml(`<script type="module">\nimport { COLS, ROWS } from "./mines.mjs"; ${comment}\n</script>\n`, page);
    assert.equal(leftoverImport(out), undefined, comment);
    assert.match(out, new RegExp(`^const \\{ COLS, ROWS \\} = __mod0; ${comment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  }
  const spaces = bundleHtml(`<script type="module">\nimport { COLS, ROWS } from "./mines.mjs";  \t\n</script>\n`, page);
  assert.match(spaces, /^const \{ COLS, ROWS \} = __mod0;$/m);
});

test("an import the bundler cannot inline is reported", () => {
  const out = bundleHtml(`<script type="module">\n  import confetti from "https://cdn.example/confetti.mjs";\n</script>\n`, page);
  assert.match(leftoverImport(out), /import confetti from/);
  assert.match(leftoverImport(`<script>\n  import "./side-effect.mjs";\n</script>\n`), /import "\.\/side-effect\.mjs"/);
  assert.match(leftoverImport(`<script>\nimport {\n  A,\n  B\n} from "https://cdn.example/x.mjs";\n</script>\n`), /^import \{$/);
  assert.equal(leftoverImport(`<script>\nimport("./later.mjs").then(start);\n</script>\n`), undefined);
});

test("an import of a name the module does not export stops the bundle with the module and the name", () => {
  assert.throws(() => bundleHtml(`<script type="module">\nimport { COLS, NOPE } from "./mines.mjs";\n</script>\n`, page), {
    message: "./mines.mjs does not export NOPE",
  });
  // The name in the module is what counts, not the alias it is imported as.
  assert.throws(() => bundleHtml(`<script type="module">\nimport { NOPE as COLS } from "./mines.mjs";\n</script>\n`, page), {
    message: "./mines.mjs does not export NOPE",
  });
  assert.doesNotThrow(() => bundleHtml(`<script type="module">\nimport {\n  COLS as w, // width\n  ROWS,\n} from "./mines.mjs";\n</script>\n`, page));
});

const tmpDirs = [];
after(() => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});
function tmpDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

// A throwaway module next to a throwaway page, so the test does not depend on any game's port.
function bundleModule(src) {
  const dir = tmpDir("rea-bundle-");
  fs.writeFileSync(path.join(dir, "x.mjs"), src);
  const htmlPath = path.join(dir, "index.html");
  return () => bundleHtml(`<script type="module">\nimport {} from "./x.mjs";\n</script>\n`, htmlPath);
}

test("a local export list is removed from the body and its names are handed back", () => {
  const out = bundleModule("export const A = 1;\nconst B = 2;\nexport {\n  B as D\n};\n")();
  assert.match(out, /^return \{ A, D: B \};$/m);
  assert.doesNotMatch(out, /B as D/);
  assert.doesNotMatch(out, /^[ \t]*export\b/m);
});

test("a quoted export name is handed back under that name", () => {
  const out = bundleModule('const B = 2;\nexport { B as "D" };\nexport const A = 1;\n')();
  assert.match(out, /^return \{ "D": B, A \};$/m);
  assert.doesNotMatch(out, /B as/);
});

test("an escape in a quoted export name stops the bundle with the module", () => {
  assert.throws(bundleModule('const A = 1;\nexport { A as "B\\u0041" };\n'), (e) => e.message.includes("x.mjs") && e.message.includes("export"));
});

test("an export the bundler cannot hand back stops the bundle with the module and the line", () => {
  for (const line of ['export { A } from "./y.mjs";', "export * from \"./y.mjs\";", "export default 1;", "  export const E = 4;", "export const { EASY, HARD } = { EASY: 1, HARD: 2 };", "export const [FIRST] = [1];"]) {
    assert.throws(bundleModule(`const A = 1, D = 2;\n${line}\n`), (e) => e.message.includes("x.mjs") && e.message.includes(line.trim()), line);
  }
  // An export after other code on the same line is refused too (#74, #118), but not the word in a comment.
  for (const line of [
    "const B = 1; export { B };",
    "foo(); export const E = 2;",
    "/* note */ const B = 1; export { B };",
    "function f() {}export const Z = 1;",
    "function g() {} export const W = 2;",
  ]) {
    assert.throws(bundleModule(`export const A = 1, D = 2;\nfunction foo() {}\n${line}\n`), (e) => e.message.includes("x.mjs") && e.message.includes(line), line);
  }
  const commented = bundleModule("export const A = 1; // the bundler reads each export; export one name or many\nexport const D = 2;\n")();
  assert.match(commented, /^return \{ A, D \};$/m);
  // Nor inside a block comment, on one line or spread over several (#79).
  const block = bundleModule("/* step one; export the names below */\nexport const A = 1;\n/*\n * do this; export that\n * it's fine; export too\n */\nexport const D = 2; /* a; export b */\n")();
  assert.match(block, /^return \{ A, D \};$/m);
  // Nor inside a string literal.
  const quoted = bundleModule('export const A = "; export default 1";\nexport const D = `x; export { y }`;\n')();
  assert.match(quoted, /^return \{ A, D \};$/m);
  // Nor inside a regex literal, even one holding a quote, an escape or a slash in a class (#86).
  for (const re of [String.raw`/"/`, String.raw`/\"/`, String.raw`/[/"]/g`, String.raw`/; export x/`]) {
    const regexQuoted = bundleModule(`const R = ${re}, S = "; export x";\nexport const A = 1;\n`)();
    assert.match(regexQuoted, /^return \{ A \};$/m, re);
  }
  // Nor when a division shares its line with a string.
  const divided = bundleModule(`const W = 10 / 2, S = "export";
export const A = 1;
export const D = 2;
`)();
  assert.match(divided, /^return \{ A, D \};$/m);
  // A refused page must not leave its modules behind: the next page starts again at __mod0.
  assert.match(bundleHtml(html(""), page), /^const \{ COLS, ROWS \} = __mod0;$/m);
});

test("a regex after => or return holding a quote does not hide an export", () => {
  // A regex after `=>` holding a quote (#92).
  const arrow = bundleModule(`export const isQuote = (c) => /"/.test(c), SEP = "; export";
`)();
  assert.match(arrow, /^return \{ isQuote, SEP \};$/m);
  // And after `return` inside a function body.
  const returned = bundleModule(`export function isQuote(c) {
  return /"/.test(c) || c === "; export";
}
`)();
  assert.match(returned, /^return \{ isQuote \};$/m);
  // But a division sharing its line with a string still bundles.
  const divided = bundleModule(`export const W = total / 2, S = "; export";
`)();
  assert.match(divided, /^return \{ W, S \};$/m);
  // A property or a name that only ends like a keyword is not one, so the slash after it is a division.
  for (const left of ["o.return", "retur"]) {
    const out = bundleModule(`export const W = ${left} / 2 + "/", S = "; export";\n`)();
    assert.match(out, /^return \{ W, S \};$/m, left);
  }
});

test("bundleAll does not overwrite docs/play when an import cannot be inlined", () => {
  const dir = tmpDir("rea-bundle-all-");
  fs.mkdirSync(path.join(dir, "games/demo/ports/web"), { recursive: true });
  fs.mkdirSync(path.join(dir, "docs/play"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "games/demo/game.json"),
    JSON.stringify({ ports: { web: { play: "ports/web/index.html" } } })
  );
  fs.writeFileSync(
    path.join(dir, "games/demo/ports/web/index.html"),
    `<script type="module">\nimport confetti from "https://cdn.example/confetti.mjs";\n</script>\n`
  );
  const existingPlay = path.join(dir, "docs/play/demo.html");
  fs.writeFileSync(existingPlay, "<!-- previous valid page -->\n");

  const { failed } = bundleAll(dir);
  assert.equal(failed, true);
  assert.equal(fs.readFileSync(existingPlay, "utf8"), "<!-- previous valid page -->\n");
});

test("bundleAll rejects a local <script src> tag and does not write docs/play", () => {
  const dir = tmpDir("rea-bundle-script-src-");
  fs.mkdirSync(path.join(dir, "games/demo/ports/web"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "games/demo/game.json"),
    JSON.stringify({ ports: { web: { play: "ports/web/index.html" } } })
  );
  fs.writeFileSync(path.join(dir, "games/demo/ports/web/main.mjs"), 'document.body.append("hello");\n');
  fs.writeFileSync(
    path.join(dir, "games/demo/ports/web/index.html"),
    '<!doctype html><title>demo</title><script type="module" src="./main.mjs"></script>\n'
  );

  const errors = [];
  const origError = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  let res;
  try {
    res = bundleAll(dir);
  } finally {
    console.error = origError;
  }
  assert.equal(res.failed, true);
  assert.equal(fs.existsSync(path.join(dir, "docs/play/demo.html")), false);
  assert.ok(
    errors.some((e) => e.includes("docs/play/demo.html") && e.includes('<script type="module" src="./main.mjs">')),
    `expected error naming page and tag, got: ${errors.join("; ")}`
  );
});

test("a bundled page runs strict, like the module script it came from", () => {
  const out = bundleModule("export const A = 1;\nexport const D = 2;\n")();
  assert.match(out, /^\(\(\) => \{\n"use strict";\n/m);
  const dir = tmpDir("rea-bundle-strict-");
  fs.writeFileSync(path.join(dir, "m.mjs"), "export function f() { leaked = 5; return typeof leaked; }\n");
  const htmlPath = path.join(dir, "index.html");
  const bundled = bundleHtml(`<script type="module">\nimport { f } from "./m.mjs";\nwindow.result = f();\n</script>\n`, htmlPath);
  const js = bundled.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.throws(() => vm.runInNewContext(js, { window: {} }), /leaked is not defined/);
});

test("a circular import stops the bundle, naming the cycle", () => {
  const dir = tmpDir("rea-bundle-cycle-");
  fs.writeFileSync(path.join(dir, "a.mjs"), 'import { b } from "./b.mjs";\nexport function a() { return b() + 1; }\n');
  fs.writeFileSync(path.join(dir, "b.mjs"), 'import { a } from "./a.mjs";\nexport function b() { return 1; }\nexport function c() { return a(); }\n');
  const htmlPath = path.join(dir, "index.html");
  const src = `<script type="module">\nimport { a } from "./a.mjs";\nwindow.result = a();\n</script>\n`;
  assert.throws(() => bundleHtml(src, htmlPath), (e) => /circular import/.test(e.message) && e.message.includes("a.mjs") && e.message.includes("b.mjs"));
  const ok = bundleModule("export const A = 1;\nexport const D = 2;\n")();
  assert.match(ok, /^return \{ A, D \};$/m);
});

test("an export line inside a comment or a template is not exported and not changed", () => {
  const out = bundleModule("/*\nexport const OLD = 1;\n*/\nconst doc = `\nexport const FAKE = 1;\n`;\nexport const A = doc, D = 2;\n")();
  assert.match(out, /^return \{ A, D \};$/m);
  assert.match(out, /^export const OLD = 1;$/m);
  assert.match(out, /^export const FAKE = 1;$/m);
  assert.match(out, /^const A = doc, D = 2;$/m);
});

test("a nested template literal does not hide an export from the leftover check", () => {
  const nested = bundleModule("export const A = `a${`b`}c`, D = 2;\n")();
  assert.match(nested, /^return \{ A, D \};$/m);
  assert.throws(bundleModule("const A = `a${`b`}c`; export default 1;\nexport const D = 2;\n"), /export not supported/);
});

test("comments inside a multiline import list do not break the bundled destructure", () => {
  const dir = tmpDir("rea-bundle-import-comment-");
  fs.writeFileSync(path.join(dir, "m.mjs"), "export const A = 2;\nexport const B = 3;\n");
  const htmlPath = path.join(dir, "index.html");
  for (const src of [
    `<script type="module">\nimport {\n  A, // first\n  B as beta /* second */\n} from "./m.mjs";\nwindow.sum = A + beta;\n</script>\n`,
    `<script type="module">\nimport {\n  A,\n  B // last\n} from "./m.mjs";\nwindow.sum = A + B;\n</script>\n`,
  ]) {
    const bundled = bundleHtml(src, htmlPath);
    const js = bundled.match(/<script>([\s\S]*?)<\/script>/)[1];
    const ctx = { window: {} };
    vm.runInNewContext(js, ctx);
    assert.equal(ctx.window.sum, 5);
  }
});
