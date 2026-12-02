# 2048: behavior spec

Original: [gabrielecirulli/2048](https://github.com/gabrielecirulli/2048) (MIT), vendored unmodified in
`originals/2048/src` (the rules live in `game_manager.js`, `grid.js`, `tile.js`). All four ports in this folder
were written from this page, not by translating those files.

## What was recorded

`record.mjs` runs the original `GameManager` unmodified inside a Node `vm`. Only the browser parts are replaced:
the input manager, the actuator, the storage, and `Math.random`, whose every value is saved in the case as `tape`.

19 cases, 24,044 inputs: 6 random games, 6 "corner" games (mostly left and down, like a human), 2 games with random
restarts, 3 late-game boards full of big tiles, one saved game one merge from the win (covers `won`, `terminated`,
`keepPlaying`) and one that ends because the board fills (covers `over`).

## State that is compared

After each input the case stores a snapshot: the 4x4 grid (`grid[x][y]`, 0 = empty, x is the column), `score`, `over`,
`won`, `terminated` and `best`. A port must reproduce every snapshot and use exactly the recorded random numbers.

## Constants

- Grid: 4x4.
- New tile: 2 when its random number is `r < 0.9`, otherwise 4.
- Win: a merge that makes 2048.
- Start tiles after `restart`: two.

## Randomness (the tape order)

After a move that changed the grid, one tile appears. **The random numbers are drawn in this order**: first the value
(`r < 0.9` gives 2, otherwise 4), then the place (`floor(r * free)` into the free cells listed column by column,
top to bottom within a column, `x` outer, `y` inner). `restart` sets up the new game with two start tiles: two
value+place pairs from the tape.

## Order of operations in one step

One step is one input: a move, `restart` or `keepPlaying`.

- **Move.** Moves are ignored while terminated. Otherwise:
  1. Every tile slides as far as it goes toward the wall. Tiles that touch with the same value merge into one of
     double value, **once per move per tile**, and the pair nearest the wall merges first (`[2,2,2,2]` slides to
     `[4,4,0,0]`, `[2,2,2,0]` to `[4,2,0,0]`).
  2. Score grows by the value of each merged tile. A merge that makes 2048 sets `won`.
  3. A move that changes nothing is ignored: no new tile, no actuate, score unchanged.
  4. After a move that changed the grid, one tile appears (see Randomness (the tape order)).
  5. If no cell is free and no two neighbours are equal, `over` is set.
- `terminated = over || (won && !keepPlaying)`.
- **keepPlaying** clears the won overlay only; it does not change the grid or draw a tile.
- **restart** clears the saved game, then sets up a new one with two start tiles (two value+place pairs from the tape).
- `best` is the highest score seen since the page loaded and survives `restart`.

## Quirks

- The original replaces its own `keepPlaying` method with a boolean on first use (`this.keepPlaying = true`). It works
  because the handler was already bound, and the port keeps the same behavior with a plain flag.
- `terminated` is not part of what the actuator receives after `keepPlaying`, because that path never calls it. The
  recording reads it from the manager instead, which is what the page shows.
- A fixture bug found while recording: a saved game whose tile `position` fields disagree with their place in the grid
  makes the original misbehave (it moves tiles by their own coordinates). Fixtures set `position` to the cell.

## Not modelled, and why that is safe

- **Animations** (tiles sliding and appearing): the actuator draws them from the grid it is handed after the move is
  already done. The game manager never reads them back, and the recording replaces the actuator.
- **The merge "pop"**: also drawn by the actuator, from `mergedFrom`, after the merged tile's value is set.
- **Touch handling**: the input manager turns a swipe into the same `move(direction)` call a key sends, and the
  recording calls those handlers directly, so a swipe cannot reach a state a key press cannot.
- **Best score kept between page loads**: the manager reads the stored best and raises it each time it hands the
  board to the actuator (at the start, on a restart and after a move that changed the board), only to show it. No
  move, merge or new tile depends on it. The recording keeps it in memory, starting at 0, so a case's `best` is the
  best of that case.

## Coverage

Read off the cases by `analyze()` in `record.mjs` (trace, inputs and tape only, independent of the port). 19 cases,
24,044 inputs, printed by `rea-games record 2048`:

| | |
|---|---|
| inputs | 24,003 moves, 40 restarts, 1 keep playing |
| moves that changed nothing | 21,003; 20,167 of them after the game had ended, mostly the corner and random cases pressing on after game over (19,359), and 420 on a won board nobody chose to keep playing |
| games started / saved games restored / ended in game over | 54 (14 cases start fresh, 40 restarts) / 5 / 15 |
| wins / wins followed by keep playing | 3 / 1 |
| highest tile / highest score | 2048 / 24,028 |
| new tiles | 3,108, of them 302 fours (value draw 0.9 or more) |
| new tiles into the last free cell | 99, of them 10 fours |
| most free cells at a tile added after a move | 15 |

## Not covered

Sizes other than 4 (the original accepts any, the ports are fixed at 4).
