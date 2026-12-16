// Records into a staging folder (cases/.record-XXXX) and moves the new cases in only when every one was recorded, so a
// failed or killed `record` leaves the folder as it was: one recording of each case, never a mix of two.
//   await stageCases(casesDir, async (write) => { write("name.json", JSON.stringify(c)); ... }, { partial })
// A full recording replaces every .json and .json.gz in casesDir. With `partial` only the cases written replace their
// own old copies (`name.json` and `name.json.gz`) and the others stay. Returns what the callback returns.
import fs from "node:fs";
import path from "node:path";

// Without `only`, record every case. An explicit empty list or an unknown case name throws ENOCASE
// before anything is recorded, instead of looking like a run that worked.
export function pickCases(all, only) {
  if (!only) return all;
  const unknown = only.filter((n) => !all.some((c) => c.name === n));
  if (only.length === 0 || unknown.length) {
    const why = only.length === 0 ? "no cases requested" : `no case ${unknown.map((n) => JSON.stringify(n)).join(", ")}`;
    const err = new Error(`${why} (cases: ${all.map((c) => c.name).join(", ")})`);
    err.code = "ENOCASE";
    throw err;
  }
  return all.filter((c) => only.includes(c.name));
}

const isCase = (f) => !f.startsWith(".") && (f.endsWith(".json") || f.endsWith(".json.gz"));
const present = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };

export async function stageCases(casesDir, fill, { partial = false } = {}) {
  fs.mkdirSync(casesDir, { recursive: true });
  sweepStages(casesDir);
  const stage = fs.mkdtempSync(path.join(casesDir, ".record-"));
  fs.writeFileSync(path.join(stage, ".pid"), String(process.pid));
  const staged = [];
  let result;
  try {
    result = await fill((file, text) => {
      if (path.basename(file) !== file || file.startsWith(".") || !file.endsWith(".json")) throw new Error(`not a case file name: ${file}`);
      if (typeof text !== "string") throw new Error(`${file}: a case is written as a JSON string, such as write(${JSON.stringify(file)}, JSON.stringify(c))`);
      fs.writeFileSync(path.join(stage, file), text);
      if (!staged.includes(file)) staged.push(file);
    });
    if (!staged.length && !partial) throw new Error(`nothing was recorded; ${casesDir} is unchanged`);
  } catch (e) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw e;
  }
  if (staged.length) swap(casesDir, stage, staged, partial);
  try {
    fs.rmSync(stage, { recursive: true, force: true });
  } catch (e) {
    if (!staged.length) throw e;
    throw new Error(
      `${e.message} (the new cases are in place; the stage is left at ${stage}; the next record removes it)`,
      { cause: e },
    );
  }
  return result;
}

function swap(casesDir, stage, staged, partial) {
  const old = path.join(stage, ".old");
  const names = partial ? staged.flatMap((f) => [f, `${f}.gz`]) : fs.readdirSync(casesDir).filter(isCase);
  const before = names.filter((f) => present(path.join(casesDir, f)));
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(stage, ".commit.tmp"), JSON.stringify({ old: before, new: staged }));
  fs.renameSync(path.join(stage, ".commit.tmp"), path.join(stage, ".commit"));
  try {
    for (const f of before) fs.renameSync(path.join(casesDir, f), path.join(old, f));
    for (const f of staged) fs.renameSync(path.join(stage, f), path.join(casesDir, f));
    fs.renameSync(path.join(stage, ".commit"), path.join(stage, ".done"));
  } catch (e) {
    try {
      restore(casesDir, stage);
    } catch (restoreError) {
      throw new Error(
        `${e.message}; the old cases could not all be put back; ` +
        `recovery stage left at ${stage}; restore failed: ${restoreError.message}`,
        { cause: e },
      );
    }
    const kept = path.join(casesDir, path.basename(stage).replace(".record-", ".kept-"));
    try {
      fs.renameSync(stage, kept);
    } catch (renameError) {
      throw new Error(
        `${e.message} (the old cases are back in place; the new recording is still in ${stage}; ` +
        `move it out before the next record, which may delete it; rename failed: ${renameError.message})`,
        { cause: e },
      );
    }
    throw new Error(`${e.message} (the old cases are back in place; the new recording is kept in ${kept})`, { cause: e });
  }
}

// undo an interrupted swap: new cases already moved in go back to the stage, the old ones go back to casesDir
function restore(casesDir, stage) {
  const { old, new: staged } = JSON.parse(fs.readFileSync(path.join(stage, ".commit"), "utf8"));
  for (const f of staged) if (present(path.join(casesDir, f)) && !present(path.join(stage, f))) fs.renameSync(path.join(casesDir, f), path.join(stage, f));
  for (const f of old) if (present(path.join(stage, ".old", f))) fs.renameSync(path.join(stage, ".old", f), path.join(casesDir, f));
  fs.rmSync(path.join(stage, ".commit"), { force: true });
}

function running(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// stages a killed `record` left behind: finished swaps are removed, interrupted ones are undone first
export function sweepStages(casesDir) {
  for (const f of fs.readdirSync(casesDir)) {
    if (!f.startsWith(".record-")) continue;
    const stage = path.join(casesDir, f);
    let st;
    try { st = fs.lstatSync(stage); } catch { continue; }
    if (!st.isDirectory()) continue;
    let pid = NaN;
    try { pid = Number(fs.readFileSync(path.join(stage, ".pid"), "utf8")); } catch {}
    if (!Number.isInteger(pid) || pid <= 0) pid = NaN;
    if (running(pid)) continue;
    if (Number.isNaN(pid) && Date.now() - st.mtimeMs < 60000) continue;
    if (present(path.join(stage, ".commit"))) {
      try {
        restore(casesDir, stage);
      } catch (e) {
        throw new Error(
          `${e.message}; an earlier recording could not be undone; its stage is left at ${stage}, ` +
          `and old cases not yet put back are in ${path.join(stage, ".old")}; the next record tries again`,
          { cause: e },
        );
      }
    }
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
