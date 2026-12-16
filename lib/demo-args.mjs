// The first argument of every scripts/demo-*.mjs is the output GIF. Without this, `--help` was taken for a file name:
// the demo rendered in full and wrote ./--help. Answers --help/-h with the script's own "Usage:" comment, exit 0,
// and refuses any other option-looking first argument, exit 2, before Playwright or a browser is touched.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function checkDemoArgs(metaUrl, argv = process.argv) {
  const file = fileURLToPath(metaUrl);
  const name = path.basename(file, ".mjs");
  const first = argv[2];
  if (first === "--help" || first === "-h") {
    const usage = fs.readFileSync(file, "utf8").match(/Usage: (node scripts\/.*)$/m);
    console.log(usage ? `Usage: ${usage[1]}` : `Usage: node scripts/${name}.mjs [out.gif]`);
    process.exit(0);
  }
  if (typeof first === "string" && first.startsWith("-")) {
    console.error(`${name}: unknown option ${JSON.stringify(first)} (the first argument is the output GIF; try --help)`);
    process.exit(2);
  }
}
