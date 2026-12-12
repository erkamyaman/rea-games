// Finds Playwright for the drivers that run an original in headless Chrome. It is not a dependency of this package:
// install it next to the repository (`npm install --no-save playwright`), or anywhere else and set PLAYWRIGHT_PATH
// to that install's playwright folder (e.g. /usr/local/lib/node_modules/playwright).
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// $PLAYWRIGHT_PATH as an absolute path; a relative one is taken from the working directory.
function envPlace(env) {
  const envPath = env.PLAYWRIGHT_PATH;
  return envPath && !path.isAbsolute(envPath) ? path.resolve(envPath) : envPath;
}

// Where to look, in order: a normal `require("playwright")`, then $PLAYWRIGHT_PATH, then two shared installs.
export function playwrightPlaces(env = process.env) {
  return ["playwright", envPlace(env), "/opt/node22/lib/node_modules/playwright", "/opt/node-tools/node_modules/playwright"].filter(Boolean);
}

export function loadPlaywright(places = playwrightPlaces(), env = process.env) {
  const require = createRequire(import.meta.url);
  let broken = null;
  for (const p of places) {
    try { return require(p); }
    catch (e) { if (!broken && !(e.code === "MODULE_NOT_FOUND" && e.message.includes(`'${p}'`))) broken = { p, e }; }
  }
  if (broken) throw new Error(`playwright at ${broken.p} was found but did not load: ${broken.e.message.split("\n")[0]}`, { cause: broken.e });
  // A PLAYWRIGHT_PATH that was searched and missed is named, rather than asked for again.
  const set = envPlace(env);
  if (set && places.includes(set)) {
    const inside = path.join(set, "playwright");
    const hint = fs.existsSync(inside) ? `; try PLAYWRIGHT_PATH=${inside}` : "";
    throw new Error(`playwright not found at PLAYWRIGHT_PATH=${env.PLAYWRIGHT_PATH}; it must be the playwright folder itself (such as /usr/local/lib/node_modules/playwright)${hint} (looked in: ${places.join(", ")}); install it with: npm install --no-save playwright && npx playwright install chromium`);
  }
  throw new Error(`playwright not found; set PLAYWRIGHT_PATH (looked in: ${places.join(", ")}); install it with: npm install --no-save playwright && npx playwright install chromium`);
}
