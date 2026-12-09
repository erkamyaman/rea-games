# cruel-mines: behavior spec

Original: `pwmarcz/kaboom` (MIT, commit 2c5cc17), vendored unmodified in `originals/cruel-mines` (`index.html`,
`index.js` with the rules, `sat.js` building the solver's input, `lib/minisat.js`, which is MiniSat compiled to
JavaScript, MIT). A mine game with no luck in it: mines are not placed when the board is made. Every reveal asks a
SAT solver what the revealed numbers still allow, and the game picks the outcome that is worst for the player but
never unfair. The port in `ports/web/cruel.mjs` and `ports/web/solver.mjs` was written from this page. It uses no SAT
solver: it counts layouts exactly (see "The facts").

**In one sentence:** everything the game decides follows from the rules and is checked by `verify`, except one
thing: which of the many mine layouts that fit the board the solver hands back. That choice cannot be derived from the
rules (see "Which layout the solver returns"), so each case carries the solver's layouts as a second tape, and the
port reads them back the way it reads the random numbers.

## What was recorded

The page runs unmodified in headless Chrome from `file://` (`driver.mjs`). Its state is read from the live `game`
object after every step. Only its inputs are replaced:

- **Clock.** `Date` (`new Date()`, `Date.now`), `performance.now`, `setTimeout` and `clearTimeout` are faked. The
  clock starts at 1000000 ms and moves only when the driver says; timers that come due fire in due order.
- **Random.** `Math.random` is a seeded generator (`mulberry32`); every value handed out is saved as `tape`. Nothing
  draws while the page loads (the driver checks it on every run).
- **Solver answers.** After load, the four `Solver` methods that return a mine layout (`anySafeShape`,
  `anyDangerousShape`, `anyShapeWithOneEmpty`, `anyShapeWithRemaining`) are wrapped. Each wrapper calls the original
  with the same arguments and returns the same object; it only writes down which question was asked and which
  boundary cells hold mines in the answer. These go to `shapes`.
- **Input.** Real DOM events on the cell elements: reveal is `mousedown`, `mouseup` and `click` with the left button;
  flag is `mousedown` and `mouseup` with the right button, then `contextmenu` (which the page cancels); chord is `mousedown` and `mouseup` with the middle button.
  Undo and Hint click their buttons (a disabled Undo does nothing). A new board types width, height and mines into the
  form (a `change` event each, as when a person leaves a field) and clicks New game. The four checkboxes (debug, allow
  guessing anywhere, safe mode, countdown) stay off.

A case is `{game, name, seed, clock0, tape, shapes, inputs: [{dt, action}], trace}`. `action` is `{type: "reveal" |
"flag" | "chord", x, y}`, `{type: "undo"}`, `{type: "hint"}` or `{type: "new", w, h, mines}`. `trace[0]` is the state
after load (a 10 x 10 board with 20 mines), `trace[i]` the state after `inputs[i - 1]`. The inputs come from scripted
bots that look only at the previous state (`record.mjs`). There are 14 cases. Recording twice gives byte-identical
files, and one case recorded with a clock that jumps 7 ms on every read is identical to the normal one: the clock
cannot change play (it only times the solver for the debug line).

## State that is compared

| Field | Meaning |
|---|---|
| `w`, `h`, `mines` | board width and height in cells, number of mines |
| `state` | `"PLAYING"`, `"WIN"` or `"DEAD"` |
| `status` | the text under the board: `"Mines: <flags>/<mines>"`, `"You win!"` or `"You lose!"` |
| `labels` | `h` strings of `w` characters: `.` hidden, `0` to `8` a revealed number |
| `flags` | `F` flag, `?` question mark, `.` neither |
| `hints` | the solver's facts about each boundary cell (`game.hints`): `S` can only be safe, `M` can only be a mine, `U` either, `.` not on the boundary. The original draws them only after a loss, but keeps them every step |
| `mineMap` | `null` while playing; after a win or a loss, the mine map the game kept (`*` mine) |
| `death` | `[x, y]` of the cell that was hit, or `null` |
| `canUndo` | whether the Undo button is enabled |
| `hint` | the hint text while it is shown, `null` when hidden |
| `asked` | the questions this step put to the solver, in order: `safe`, `mine`, `outsideEmpty`, `outsideMine` |

Everything is compared exactly.

## Constants

| | |
|---|---|
| start board | 10 x 10, 20 mines (the form's values at load) |
| neighbours | the up to 8 cells around, visited row by row: `y - 1` to `y + 1`, and in each row `x - 1` to `x + 1` |
| hint time | 1000 ms per press, one timer per press |
| hint texts | `You flagged a cell that could be empty.`, `You can play anywhere!`, `There are safe cells.`, `There are no safe cells, but you can guess.`, `All surrounding cells are deadly. You need to play elsewhere.` |
| presets on the original page | 8 x 8 with 8, 10 x 10 with 20, 15 x 15 with 50, 10 x 10 with 50 (the recorder types sizes directly) |

## Randomness (the tape order)

Two tapes, both read front to back:

- `tape`: the random numbers. Only one thing draws them: placing mines off the boundary during a reveal (below).
  Given `count` mines to place, if `count > 0`: list the hidden cells that are not on the boundary, row by row (`y`
  outer, `x` inner), leaving out the clicked cell when the question was `outsideEmpty` or `outsideMine`. Shuffle that
  list with `for i = n - 1 down to 1: j = floor(r * (i + 1)), swap(i, j)` (that is `n - 1` numbers, none when
  `n <= 1`), then the first `count` cells of the list are mines. With `count <= 0` nothing is drawn.
- `shapes`: one entry per question, in the order asked: `{ask, mines: [[x, y], ...]}`, the boundary cells holding a
  mine in the solver's answer (sorted by row, then column). The first reveal of a board has an empty boundary, so its
  layout is always empty and the first click is decided by the random numbers alone.

The port checks every recorded layout before using it: the question must be the one the port asked, and the layout
must fit the board by the port's own rules (only boundary cells, every revealed number met, the total in range, the
question's condition). If it does not fit, the port says so in `asked` and goes on with a layout of its own, so a
wrong rule fails as a trace difference.

## Order of operations in one step

One step is: the action, then the clock moves by `dt` (hint timers that come due fire), then the state is read.

### The facts

The **boundary** is every hidden cell next to at least one revealed cell; the other hidden cells are **outside**.
A **layout** is a choice of mines on the boundary such that every revealed number equals its mine neighbours, and
the number of boundary mines is between `lo = mines - (outside cells)` and `hi = mines`. Flags play no part.

- `canSafe(c)`: some layout leaves boundary cell `c` empty. `canMine(c)`: some layout puts a mine on it.
- `hasSafe`: some boundary cell has `canMine` false. `hasNonDeadly`: some boundary cell has `canSafe` true.
- `outsideIsSafe`: no layout has fewer than `hi` boundary mines (all mines must be on the boundary).
- `outsideCanBeSafe`: `lo < 0`, or some layout has at least `lo + 1` boundary mines; plus the quirk below.

The facts are recomputed after every reveal (also one that loses), after undo and on a new board, never after a flag.
`hints` shows `canSafe` / `canMine` per boundary cell.

### Actions

- **reveal (x, y)**: ignored unless the game is playing, the cell is hidden and it has no `F` flag (a `?` does not
  block). It starts a new undo entry. Then the question:
  - on the boundary: `safe` if `canSafe && (!canMine || !hasSafe)`, else `mine`. A cell that must be safe is safe; a
    cell that may be either is a mine whenever some boundary cell is provably safe, and safe when none is (a forced
    guess); a cell that must be a mine is a mine.
  - outside: `outsideEmpty` if the boundary is empty, or `outsideIsSafe`, or not `hasNonDeadly`; else `outsideMine`.
    So with the default settings a guess off the boundary is a mine unless every boundary cell is deadly or every
    mine is already on the boundary.

  The solver answers with a layout (from `shapes`) that meets the question: `safe` leaves the cell empty, `mine` puts
  a mine on it, `outsideEmpty` has at least `lo + 1` boundary mines (when the boundary is not empty), `outsideMine`
  at most `hi - 1`. The mine map is the layout's mines, then `left = mines - (layout mines)`: for `outsideMine` the
  clicked cell is a mine and `left - 1` more are placed outside; otherwise `left` are placed outside (see the tape).
  If the clicked cell is a mine: `state = DEAD`, `death = [x, y]`, the map is kept as `mineMap`. Otherwise **flood**
  from it. Then the facts are recomputed.
- **flood (x, y)**: `n` = mines among the neighbours in the map. Add the cell with its `F` and `?` marks to the undo
  entry, clear both marks, set the label to `n`, count it revealed. If revealed cells + mines = `w * h`:
  `state = WIN`, keep the map as `mineMap`, return. If `n = 0`, flood each neighbour that is still hidden at the
  moment it is reached, in neighbour order (marks do not stop it).
- **flag (x, y)**: ignored unless playing and the cell is hidden. None, then `F`, then `?`, then none.
- **chord (x, y)**: ignored unless playing and the cell is revealed. If its number is larger than the `F` flags
  around it (a `?` does not count), ignored. Otherwise one undo entry is started and every neighbour, in order, gets a
  full reveal of its own (its own question, facts recomputed after each). Once the game has ended, the rest do
  nothing.
- **undo**: only while `DEAD` (the button is disabled otherwise). The last undo entry is taken off: each cell in it is
  hidden again, uncounted, and gets its marks back. `state = PLAYING`, `mineMap` and `death` are cleared, the
  solver's memory is cleared (see Quirks), the facts are recomputed.
- **hint**: ignored unless playing. The text is the first that applies: a flagged cell (row by row) that is on the
  boundary with `canSafe`, or outside while `outsideCanBeSafe`: *You flagged a cell that could be empty.*; the
  boundary is empty: *You can play anywhere!*; `hasSafe`: *There are safe cells.*; `hasNonDeadly`: *There are no
  safe cells, but you can guess.*; else *All surrounding cells are deadly. You need to play elsewhere.* The text is
  shown and a 1000 ms timer is started.
- **new (w, h, mines)**: a fresh board: all hidden, no marks, an empty undo list, playing, facts recomputed. The hint
  text and its timers are outside the board and carry over.

Then the clock: if any hint timer comes due within `dt`, the hint is hidden.

## Which layout the solver returns

The question (`safe`, `mine`, ...) follows from the facts, and any correct solver gives the same facts. The layout
does not: the game takes the first model MiniSat finds for a DIMACS text that `sat.js` builds again for every query.
`node games/cruel-mines/solver-choice.mjs` measures this on the recorded cases (about 2 minutes):

```
Part 1 (port, 6 other layouts drawn per question):
  outsideEmpty    57 questions, another layout fits in 1, another layout changes the board in 1
  safe          1624 questions, another layout fits in 1403, another layout changes the board in 678
  mine            72 questions, another layout fits in 60, another layout changes the board in 60
  outsideMine     37 questions, another layout fits in 34, another layout changes the board in 34
Part 2 (the original's solver in a vm):
  1790 questions, recorded layout reproduced 1790
  same formula again: same layout 1790; clauses reversed: 857; boundary variables renumbered: 756
  boundary of 30 cells or fewer: 746; rule "safe first, reading order" gives the same layout: 248; backwards: 314
```

1. **It changes what the player sees.** For 678 of the 1,624 `safe` answers, another layout that fits the same board
   and question, played with the same random numbers, shows a different number on that same click. For a loss, a
   different layout gives a different mine map in 94 of 109 losses. Six draws per question is a lower bound.
2. **The solver is deterministic.** Part 2 runs the original's `index.js`, `sat.js` and `lib/minisat.js`, unmodified, in
   a Node vm, replays every case's inputs and random numbers, and gets every recorded layout back. The same text
   solved again gives the same layout every time, so nothing carries over between calls.
3. **It is not a property of the board.** The same formula with its clauses listed in reverse order, or with the
   boundary variables numbered the other way round, has exactly the same models, yet MiniSat returns the same layout
   in only 857 and 756 of the 1,790 questions. Two simple rules a spec could state (walk the boundary in reading
   order, or backwards, and keep each cell empty whenever the rest can still fit) give MiniSat's layout in 248 and
   314 of the 746 questions with a boundary of 30 cells or fewer.

An example from `edges` (step 48): a 5 x 5 board with 12 mines, one number revealed, the player clicks (3, 0). No
boundary cell is provably safe, so this is a forced guess and the cell is safe. Both layouts below fit the 3; the outside
mines come from the same random numbers.

```
before          MiniSat's layout     shows      another layout    would show
. . . . .       . . . . *            . . . 3 .  . . . . .         . . . 2 .
. . . . 3       . . . * 3            . . . . 3  . . . * 3         . . . . 3
. . . . .       . . . * .            . . . . .  . . . * *         . . . . .
. . . . .       . . . . .            . . . . .  . . . . .         . . . . .
. . . . .       . . . . .            . . . . .  . . . . .         . . . . .
```

So the layout depends on the exact clause text (the order `sat.js` writes them in, how it numbers the boundary cells
and the helper variables of its counter) and on MiniSat's search (its decision order, the clauses it learns, its
restarts). A port could match it only by building that text the same way and running the same solver, which is the
line-by-line port this project does not do. The cases therefore carry the layouts (`shapes`), and `verify` checks
everything else.

## Quirks

- **A flag off the boundary can be called wrong when it is right.** `outsideCanBeSafe` asks the solver for a layout
  with at least `lo + 1` boundary mines through a counter over the boundary cells the game had not yet decided. When
  that count is beyond the counter's end, `sat.js` asserts only what fits and the solver finds a layout, so the answer
  is yes. The port keeps the same memory of decided cells (`known`): on every recompute, before the facts, every hidden
  neighbour of a number with exactly that many hidden neighbours is known to be a mine; after the facts, every boundary
  cell that was not known and is now decided becomes known (for the next recompute). Undo and a new board clear it. If
  `lo - (known mines on the boundary) >= (boundary cells not known)`, `outsideCanBeSafe` is true. It decided 2 recorded
  hints, both in `hints`; without it that case fails at step 111.
- **Hint timers are never cancelled.** Two presses 600 ms apart: the first press's timer hides the second text 400 ms
  after it appeared.
- **Guessing off the boundary is fatal** with the default settings while any boundary cell may be safe, even when the
  clicked cell could be empty in some layout.
- **A `?` mark does not protect a cell:** reveal ignores only `F`. Flood opens marked cells and drops their marks; undo
  gives them back. Chord counts only `F`.
- **The undo button works only after a loss**, and takes back the whole move that lost (all cells a chord opened).

## Not modelled, and why that is safe

- **How MiniSat picks its layout**: given by `shapes` (above). The port's play page picks its own layout at random
  among those that fit.
- **The solver's cache**, apart from the memory the quirk above needs: it stores only facts that are already decided,
  so it never changes a fact. The same counter cut-off in `anyShapeWithOneEmpty`, and the `NaN` clause `sat.js` writes
  when `anyShapeWithRemaining` or `outsideIsSafe` asks for fewer than zero mines, only arise when every hidden cell is a
  mine (the game is already won) or give the right answer (MiniSat reports the `NaN` as a parse error, which reads as
  "no layout", the correct answer there).
- **Drawing**: cell classes, sprites, the board's scaling to the window, the debug line. The clock only times the
  solver for the debug line (see "What was recorded").
- **Touch long-press flags**: the page adds them only on touch devices; the recording uses a mouse.

## Coverage

From the 14 traces (`record.mjs` prints this per case): 3,163 inputs, 3,177 states, 114,612 random numbers, 1,790
solver layouts (1,624 `safe`, 72 `mine`, 57 `outsideEmpty`, 37 `outsideMine`). 41 boards from 2 x 1 to 30 x 30
(including the one-row boards 2 x 1 and 7 x 1 and the one-column board 1 x 6; 30 x 16 with 99 mines, 10 x 10 with 50,
a 3 x 3 with 8 and a 5 x 5 with 24 won on the first click),
37 games won, 109 lost and taken back with undo, 307 forced guesses that came out safe, 16 clicks off the boundary that
were safe because all boundary cells were deadly or all mines were on the boundary, 292 chords that asked the solver,
197 hints shown (all five texts, presses closer together than 1 s, presses after the end that do nothing), flags and
`?` marks opened by floods and given back by undo, actions after a win or loss that do nothing, and a disabled undo.

## Not covered

- **Which layout the solver returns.** `verify` does not show that a port picks the original's layout; the case gives
  it. It does show that the port asks the same question every time, that each recorded layout fits the port's rules,
  and everything that follows from it.
- The settings: allow guessing anywhere, safe mode (double-click to reveal), countdown numbers and debug mode. All
  were off.
- Double-click (a chord on a number, a reveal on a hidden cell), touch input.
- The flag quirk decided only 2 recorded hints.
- Boards wider or taller than 30 (the form allows 30 at most) and the most mines on a large board.
