// Fills www/ (the Capacitor web directory) from docs/play/ and src/. Nothing in www/ is edited by hand:
// the play pages are copied byte for byte, so `node bin/rea-games.mjs verify all --port web` covers them.
// Run `node scripts/bundle.mjs` in the repository root first if a web port changed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, "..");

// The games the start page offers: file name in docs/play/ (without .html) and the label on its button.
export const GAMES = [
  { id: "2048", title: "2048", blurb: "Slide and merge tiles" },
  { id: "dino", title: "Dino", blurb: "Jump and duck" },
  { id: "canvas-bird", title: "Canvas Bird", blurb: "Tap to flap" },
  { id: "blocks", title: "Blocks", blurb: "Falling blocks" },
];

export function syncWeb({ playDir = path.join(app, "..", "..", "docs", "play"), srcDir = path.join(app, "src"), outDir = path.join(app, "www") } = {}) {
  for (const g of GAMES) {
    if (!fs.existsSync(path.join(playDir, `${g.id}.html`))) {
      throw new Error(`docs/play/${g.id}.html is missing: run node scripts/bundle.mjs in the repository root first`);
    }
  }
  const template = fs.readFileSync(path.join(srcDir, "index.html"), "utf8");
  if (!template.includes("<!-- games -->")) {
    throw new Error("src/index.html has no <!-- games --> line for the game links");
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, "play"), { recursive: true });
  for (const g of GAMES) fs.copyFileSync(path.join(playDir, `${g.id}.html`), path.join(outDir, "play", `${g.id}.html`));
  // the start page lists GAMES, so a game is added in one place
  const cards = GAMES.map((g) => `      <a class="game" href="play/${g.id}.html"><b>${g.title}</b><span>${g.blurb}</span></a>`).join("\n");
  const page = template.replace("<!-- games -->", cards);
  fs.writeFileSync(path.join(outDir, "index.html"), page);
  return GAMES.map((g) => `play/${g.id}.html`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const files = syncWeb();
    console.log(`www/ filled: index.html and ${files.join(", ")}`);
  } catch(e) {
    console.error(`sync-web: ${e.message}`);
    process.exitCode = 1;
  }
}
