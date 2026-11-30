// Runner protocol: a case on stdin, { trace, tapeUsed } on stdout.
// The case brings two tapes: `tape`, the random numbers the original drew, and `shapes`, the boundary layout its
// solver returned for each question (see GAME.md, "Randomness (the tape order)"). Each recorded layout is checked
// against this port's own rules before it is used; one that does not fit shows up in the trace as a note on the
// question.
import { createState, step, snapshot } from "./cruel.mjs";
import { fits } from "./solver.mjs";

const c = JSON.parse(await new Promise((r) => { let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => r(s)); }));
let used = 0;
// past the end of the tape the port keeps counting (verify reports the count) and gets 0, so the trace shows where
const rng = () => (used < c.tape.length ? c.tape[used++] : (used++, 0));
let shapesUsed = 0;
// after a difference the port goes on with a layout of its own (picked with a fixed generator, not from the tape),
// so a wrong rule shows up as a trace difference instead of a crash
const own = (ask, facts, x, y, note) => ({ cells: facts.pick(ask, x, y, () => 0) ?? [], note });
const layout = (ask, facts, x, y, labels) => {
  const rec = c.shapes[shapesUsed];
  if (!rec) return own(ask, facts, x, y, "no recorded layout left");
  shapesUsed++;
  if (rec.ask !== ask) return own(ask, facts, x, y, null); // the traced question already differs
  if (!fits(facts, labels, ask, x, y, rec.mines)) return own(ask, facts, x, y, "the recorded layout does not fit this board");
  return { cells: rec.mines, note: null };
};

const s = createState();
const env = { rng, layout: (ask, facts, x, y) => layout(ask, facts, x, y, s.labels) };
const trace = [snapshot(s)];
for (const inp of c.inputs) {
  step(s, inp, env);
  trace.push(snapshot(s));
}
process.stdout.write(JSON.stringify({ trace, tapeUsed: used }));
