# Rocks: behavior spec

Original: [dmcinnes/HTML5-Asteroids](https://github.com/dmcinnes/HTML5-Asteroids) (MIT, Doug McInnes), vendored
unmodified in `originals/rocks` (`game.js` the whole game, `index.html` the page, jQuery 1.4.1, `ipad.js` touch
controls, two sound effects). The page's typeface file (the Vector Battle font) is left out, as its author lists it as
free for personal use only; the driver serves a stub face with empty glyphs in its place, and re-recording all 12 cases
with it gave byte-identical files. The port in `ports/web/rocks.mjs` was written from this page and from reading the
original's rules, not by translating them line by line. The rebuild is called "rocks": Asteroids is a trademark of its
owner.

## What was recorded

The page runs unmodified in headless Chrome (`driver.mjs`); its canvas is 780 x 540 (the page's own size). The game
keeps its objects in globals (`Game`, `KEY_STATUS`), so the state is read from them after every input. Only the page's
inputs are replaced:

- **Clock.** `Date`, `Date.now` and `performance.now` read a fake clock that starts at 1000000 ms; the page sees
  `floor(t)`. `requestAnimationFrame` only queues its callback. A step sends the key events (on `document`, so jQuery's
  handlers on `window` get them), then moves the clock by `dt` and runs every queued callback once, in the order queued.
- **Random.** `Math.random` is split in two seeded streams by its caller (see below); the play stream is saved as `tape`.
- **Sound.** `HTMLMediaElement.play` and `load` do nothing (the game starts muted anyway). Requests that are not
  `file:` are blocked; the page makes none.
- **Errors.** A frame that throws is caught and counted (`errors`); so is an error thrown from a key handler.

A case is `{game, name, seed, clock0, tape, inputs, trace}`. An input is `{dt, keys}`; `keys` is an ordered list of
`+key` (down) and `-key` (up), key one of `space left up right down f g h m p`. `trace[0]` is the state after load (the
first frame runs as the page loads, with `delta` 0), `trace[i]` the state after `inputs[i-1]`.

The inputs come from scripted pilots that look only at the previous state (`record.mjs`): they aim at the target that
will reach the ship first (else the nearest, the saucer counting as nearer), lead it, fire when it is inside the
cone a shot can hit, brake by thrusting against their own motion, and start a new game from the title screen. Their
knowledge of the field is their own copy; every number in a trace comes from the original.

There are 12 cases, 44100 inputs and 44112 recorded states.

## State that is compared

```
{fsm,            "boot" "waiting" "start" "spawn_ship" "run" "new_level" "player_died" "end_game"
 timer,          the state machine's shared timer (whole ms) or null
 score, lives,
 level,          rocks per new wave (5 on the title screen, 2 at the start of a game, at most 12)
 alienAt,        when the saucer may next appear (ms), null before the first game
 loops,          frame callbacks waiting for the next step (0 paused or stopped, 2 after a double resume)
 errors,         frames (or key handlers) that threw
 ship:  {on, x, y, rot, vx, vy, cool},            rot in degrees, speeds in px per delta unit, cool = reload left
 shots: [10 x ([x, y, time] or null)],            the ship's shots in pool order, null when not flying
 alien: {on, x, y, vx, vy, cool},                 the saucer
 alienShots: [3 x ([x, y, time] or null)],
 rocks: [[x, y, rot, scale, flipped, on], ...],   in the order they run; flipped 1 when its outline is mirrored
 booms: [[x, y, scale], ...]}                     explosions, in the order they run
```

Numbers are compared exactly (`lib/compare.mjs`).

## Constants

| | |
|---|---|
| field | 780 x 540 px; collision grid of 13 x 9 cells of 60 px (`round(780 / 60)`, `round(540 / 60)`), wrapping at the edges |
| time | `delta = (now - last) / 30`: one delta unit is 30 ms; no cap |
| ship | outline `(-5,4) (0,-12) (5,4)`; turn 6°/delta; thrust 0.5 px/delta² along the nose; when faster than 8 px/delta, speed x 0.95 per frame; reload 10 delta; starts at (390, 270) |
| shots | 10 for the ship, 3 for the saucer; speed 6 px/delta; life: dies the frame `time` passes 50 delta |
| rocks | outline `(-10,0) (-5,7) (-3,4) (1,10) (5,4) (10,0) (5,-6) (2,-10) (-4,-10) (-4,-5)`, scale 6, then 2, then 2/3; 5 on the title screen, 2 at the start of a game, one more each wave (at most 12) |
| score | `120 / scale` for a rock hit by the ship's shot (20, 60, 180), 200 for the saucer hit by the ship's shot |
| saucer | outline `(-20,0) (-12,-4) (12,-4) (20,0) (12,4) (-12,4) (-20,0) (20,0)`; enters at x = -20 (moving right, 1.5 px/delta) or 800 (moving left); vertical speed ±1; fires every 22 delta |
| explosion | grows `scale` by delta from 1, removed when it passes 8 |
| waits | 1000 ms before a respawn and before a new wave, 5000 ms on "game over"; the saucer first comes `30000 + 30000 r` ms after the start, then `30000 r` ms after it last appeared |

## Randomness (the tape order)

`Math.random` is told apart by the line that calls it. Two callers only change the drawing and get their own seeded
stream, not on the tape: the exhaust flicker (`game.js` line 399, once a frame while thrusting) and the five lines of an
explosion (line 689, five per explosion). `node games/rocks/record.mjs --visual` replays every case with two other seeds
for that stream: 24 of 24 replays gave the same tape and trace. Everything else goes to the tape, in the order it
happens:

- **Saucer placement** (`r < 0.5` enters from the left, then `y = r * 540`): when the page loads, and whenever the saucer
  is hit or leaves the field.
- **A new rock** (title screen, start, each wave): `x = r * 780`, `y = r * 540`, drawn again (both) while the 3 x 3 cells
  around it hold a visible ship, shot, saucer or saucer shot; then `vx = r * 4 - 2`, `vy = r * 4 - 2`, mirror if
  `r > 0.5`, `vrot = r * 2 - 1`. So the count per rock depends on what is on the field.
- **Start**: one number for the first saucer time.
- **Run**: one number when the saucer appears (the next time).
- **A broken rock**, per piece: `vx = r * 6 - 3`, `vy = r * 6 - 3`, mirror if `r > 0.5`, `vrot = r * 2 - 1`.
- **Saucer, each frame it is in a cell**: when as many of the three cells above it as of the three below hold a chain,
  `r < 0.01` flips its vertical speed; when it fires, `angle = 2 pi r`. No number is drawn when the count decides, or when
  all three shots are flying.

## Order of operations in one step

Key events come first, in order. Each key down sets `KEY_STATUS[key]`, and then a second handler acts on `p` (pause),
`f` (frame counter) and `m` (sound). Each key up clears it. Unpausing sets `last = now` and runs one frame inside the
handler. Then the clock moves, and every frame callback queued so far runs once: those queued before the step, and the
one an unpause in this step's keys queued. A frame that finishes without being paused queues the next one.

**One frame:**

1. The state machine acts on `now = floor(t)`:
   - `boot`: 5 rocks, then `waiting`.
   - `waiting`: if space is down, clear it (so the start does not fire a shot) and go to `start`.
   - `start`: every rock dies; ship shots and the saucer become invisible (they keep their cells and, for shots, their
     `time`); saucer shots are left alone. Score 0, lives 2, level 2, that many rocks, the first saucer time,
     `spawn_ship`.
   - `spawn_ship`: the ship goes to (390, 270); if the 3 x 3 cells around it hold no visible rock, saucer or saucer shot,
     it gets `rot = 0`, zero speed, becomes visible, `run`. Otherwise it tries again next frame.
   - `run`: no rock in the list means `new_level`. Then, if the saucer is invisible and `now > alienAt`, it appears and
     `alienAt = now + 30000 r`.
   - `new_level`: start the shared timer if it is null; after more than 1000 ms, clear it, `level + 1` (at most 12), that
     many rocks, `run`.
   - `player_died`: lives below 0 means `end_game`; otherwise the timer as above, then `spawn_ship`.
   - `end_game`: the timer as above with 5000 ms, then `waiting`.
2. `delta = (now - last) / 30`, `last = now`.
3. Every body runs, in list order: the ship, its 10 shots, the saucer's 3 shots, the saucer, then rocks and explosions
   in the order they were made. Bodies added during the frame run in the same frame. A body marked dead is removed
   right after its own run.

**A body's run:**

1. **Move** (only if visible): forget its cached outline points; its own pre-move (below); `v += a * delta`;
   `pos += v * delta`; `rot += vrot * delta`, then `rot - 360` if above 360, else `rot + 360` if below 0; its post-move.
2. **Cell** (only if visible): the cell is `floor(x / 60), floor(y / 60)`, an index past the end being 0 and a negative
   one the last. On a new cell it leaves the old cell's chain and is put at the head of the new one.
3. **Look for hits**, if it is visible and has a cell: the heads of the chains of its cell and the 8 around it, in the
   order own, north, south, east, west, north-east, north-west, south-east, south-west. Each chain is walked through
   `next`. Another body is tested if it is visible, is not this body, and is a kind this body looks for: its outline
   points (cached until it next moves; a shot's point is its position) are tested one by one. On the first point inside
   this body's outline, the other body's hit handler runs, then this body's, and that pair is done. The walk then goes
   on from the other body's `next`, which is null if the hit took it out of its chain.
4. **Copies across the edges**: if its cell is on the left or right edge (and it wraps sideways), `x` moves by
   `+780` / `-780`, it looks for hits again against the same heads, and `x` moves back if it still has a cell. The same
   for the top and bottom edges with `y`, then for corner cells both at once.

Who looks for whom: the ship for rocks, the saucer and saucer shots; rocks for the ship, ship shots, the saucer and saucer
shots; the saucer for rocks, the ship and ship shots. Shots and explosions look for nothing.

**Inside an outline** is the browser's `isPointInPath` with the non-zero rule: the point (single precision) is taken
through the inverse of the canvas transform the body drew under (move to `x, y`, turn by `rot`, grow by `scale`), and a
point on an edge counts as inside.

### The ship

Pre-move: left gives `vrot = -6`, else right `+6`, else 0. Up sets `a = 0.5 (cos, sin)((rot - 90)°)`, otherwise `a = 0`.
`cool -= delta` while it is above 0. With space down and `cool <= 0`: `cool = 10`, and the first shot in the pool that is
not flying starts at the nose `(x, y) + 4 (cos, sin)((rot - 90)°)` with speed `6 (cos, sin)(...) + ship speed`; no shot
if all 10 fly. Last, if its speed is above 8, both speeds are multiplied by 0.95. Post-move: wraps (`x > 780` gives 0,
`x < 0` gives 780; the same for `y`).

Hit: an explosion at the other body, state `player_died`, invisible, leaves its chain, cell null, `lives - 1`.

### Shots

Pre-move: if visible, `time += delta`; once `time > 50`, invisible and `time = 0` (the move still finishes, and the shot
stays in its chain). Post-move: wraps like the ship. Hit: `time = 0`, invisible, leaves its chain, cell null. Saucer
shots behave the same.

### Rocks

Post-move: wraps. Hit: if the other is a ship shot, `score += 120 / scale`. `scale /= 3`; if still above 0.5, three
pieces: each is a copy of the rock as it is now (position, turn, cell, chain link, visibility, all of it), with new speeds
and turn from the tape (mirror = reverse the outline's flat number list), then moved once with `delta = scale * 3`, and
added to the list. Then an explosion at the other body, and the rock dies (invisible, marked dead, leaves its chain, cell
null).

### The saucer

Does not wrap sideways. Pre-move: nothing if it has no cell. Otherwise count the cells north, north-east, north-west
whose chain is not empty, and the same to the south (any body counts, visible or not, explosions too): more above gives
`vy = 1`, more below `vy = -1`, a tie flips `vy` when `r < 0.01`. Then `cool -= delta`; at or below 0, `cool = 22` and the
first saucer shot not flying starts at the saucer with speed `6 (cos, sin)(2 pi r)`. Post-move: wraps vertically; moving
right past 800 or left past -20, it becomes invisible and is placed again.

Hit: 200 points if the other is a ship shot, an explosion at the other body, invisible, placed again. It keeps its cell
and its place in the chain.

### Explosions

Made visible at the other body's position. Pre-move: `scale += delta`; once above 8 it dies. They enter the grid like
any body (that matters to the saucer's count).

## Quirks

- **The browser's sine and cosine.** Chrome returns the correctly rounded `Math.sin` and `Math.cos` (all 434,412 test
  angles matched an exact reference); Node's are one unit in the last place off for about 1 angle in 30. The first
  recordings failed at the ship's speed by that one unit, so the port computes its own correctly rounded sine and cosine
  (double-double arithmetic) and uses them everywhere the game turns an angle.
- **A body keeps looking after it dies.** A body hit in its own look goes on testing the rest of its chains. A rock broken
  in its own look can be hit again: its pieces are then copies of a dead rock (invisible, marked dead, removed at once),
  and it scores again. The recordings have one.
- **The ship hit twice in one look stops the game.** The second hit runs the other body's handler (a rock breaks), then
  the ship's, which makes an explosion, sets `player_died` and hides the ship, then reads the cell it no longer has and
  throws. The frame ends there and queues no next frame: the game stops, and `lives` is not lowered the second time.
  Pausing and resuming starts a new loop (`pilot-stalls` does that).
- **And the canvas keeps the ship's transform.** The throw skips the `restore` that ends the ship's look, so for the rest
  of the page's life every outline is drawn under that leftover transform while the points tested are still in field
  units. Hits after that are tested in the wrong place (the port keeps that transform; the first try without it found a
  rock hit by a shot 106 steps after the restart that the original never saw).
- **Pieces may not be in any chain.** A piece copies the rock's cell, but no chain points at it. Until it moves to another
  cell nobody else finds it (it still finds others), and leaving the old cell does nothing. 508 such leaves happen in
  the recordings.
- **Shots stay in their chain when they run out** and are found there again when fired. The saucer stays in its chain
  when hit or hidden, and the start of a game hides ship shots and the saucer without taking them out.
- **Copies across an edge use the moved position for good if the body dies there.** A rock broken in its left-right copy
  look keeps `x` shifted by the field width (its pieces start there and wrap back on their first move). The saucer has
  no sideways copy, but when it is hit in its top-bottom copy look it is placed again and then moved back by the field
  height.
- **An invisible body tests against the last outline drawn.** The saucer hit in its main look still has its cell, so on a
  top or bottom row its copy look runs with nothing drawn: the outline it drew a moment ago, where it was, is what is
  tested.
- **The saucer counts dead things.** Its up and down count reads chain heads, so a spent shot or an explosion above it
  pushes it down.
- **Space held at the start.** The title screen clears space when it starts a game, so a held space bar does not fire
  until it is pressed again.
- **Two frame loops.** Pausing and resuming in the same step leaves the queued frame and adds a new one: from then on two
  frames run per step, the second with `delta` 0.

## Not modelled, and why that is safe

- **Drawing**: the screen, the text (a stub face while recording, see above), the lives display, the grid overlay (`g`) and the frame counter
  (`f`) only draw. The canvas state they leave matters only through the transform after an error, which is modelled.
- **Sound** (`m` and the two effects): nothing reads it.
- **The exhaust flicker and the explosion lines** use the cosmetic stream; the `--visual` check shows play does not
  change with it.
- **Touch** (`ipad.js`): it only runs when the browser says it is an iPad. The recorder is a desktop browser.
- **`h` and the down arrow** only set `KEY_STATUS`, which nothing reads. The pause key also sets `KEY_STATUS.p`, unused.
- **Exact rounding at an outline's edge**: the port takes the point through the inverse transform in double precision,
  while the browser keeps its path in single precision. They can disagree only for a point within about 1e-5 px of an
  edge; no recorded hit is that close.

## Coverage

Read off the traces by `analyze` in `record.mjs`:

| | |
|---|---|
| games started / game over | 26 / 15, 56 ship deaths |
| waves cleared | 4 |
| rocks broken (big / middle / small) | 57 / 125 / 232 |
| saucer appearances / hit by the ship's shots | 30 / 9, 248 saucer shots fired |
| ship shots | at most 5 in the air at once (reload 10, life 50): the pool of 10 is never used up |
| speed limit | top ship speed 18.17 px/delta at 100 ms frames (one frame of thrust before the limit acts), 8.24 at 60 Hz |
| frame times | 8, 16.7, 20, 33, 50 and 100 ms, and stalls of 100 to 400 ms |
| pause / resume | 11 stops (10 by pause, 1 by the error), 10 resumes, 2 of them double (two loops) |
| errors | 1: the ship hit twice, the loop restarted with pause and resume |
| collision paths (counted by running the port over the cases) | 412 hits in the main look, 11 in a copy across an edge, 2 by a body that had already died that look (the ship, a rock), every pair of kinds that can meet |

The cases: `idle-title`, `sit-still` (never moves: deaths, respawn waits, game over, title, a new game), `pilot-60fps`,
`pilot-mixed-dt`, `pilot-100ms`, `pilot-8ms`, `pilot-stalls`, `thruster` (flies a lot: the speed limit and wrapping),
`spinner` (turns and fires all the time), `sloppy` (misses a lot, six games), `pause-and-keys` (pauses, double resumes, and the keys that do nothing),
`saucer-hunt` (30 Hz, long games).

## Not covered

- A full shot pool (all 10 flying): with a reload of 10 and a life of 50 delta units it never fills, so the "no free
  shot" branch never runs.
- The saucer hit while testing against an old outline (its copy look after being hit on a top or bottom row).
- Two errors (the leftover transforms stacking up).
- A rock hit by a saucer shot that was fired again while it was still linked in the chain where it last ran out. The
  stale link only changes who finds whom; the hit is the same code as any other. (A shot that has run out is invisible,
  so nothing tests it while it waits there; its link only counts as a body in that chain.)
- Touch controls, and any other canvas size (the iPad page is 1020 x 660).
- Firefox: there the original uses its own point-in-polygon instead of `isPointInPath`; only Chrome was recorded.
