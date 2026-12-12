// Finds Playwright for the drivers that run an original in headless Chrome. It is not a dependency of this package:
// install it next to the repository (`npm install --no-save playwright`), or anywhere else and set PLAYWRIGHT_PATH
// to that install's playwright folder (e.g. /usr/local/lib/node_modules/playwright).
import { createRequire } from "node:module";
import path from "node:path";

// Where to look, in order: a normal `require("playwright")`, then $PLAYWRIGHT_PATH, then two shared installs.
export function playwrightPlaces(env = process.env) {
  const envPath = env.PLAYWRIGHT_PATH;
  const resolved = envPath && !path.isAbsolute(envPath) ? path.resolve(envPath) : envPath;
  return ["playwright", resolved, "/opt/node22/lib/node_modules/playwright", "/opt/node-tools/node_modules/playwright"].filter(Boolean);
}

export function loadPlaywright(places = playwrightPlaces()) {
  const require = createRequire(import.meta.url);
  let broken = null;
  for (const p of places) {
    try { return require(p); }
    catch (e) { if (!broken && !(e.code === "MODULE_NOT_FOUND" && e.message.includes(`'${p}'`))) broken = { p, e }; }
  }
  if (broken) throw new Error(`playwright at ${broken.p} was found but did not load: ${broken.e.message.split("\n")[0]}`, { cause: broken.e });
  throw new Error(`playwright not found; set PLAYWRIGHT_PATH (looked in: ${places.join(", ")}); install it with: npm install --no-save playwright && npx playwright install chromium`);
}
