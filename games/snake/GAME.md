# snake: behavior spec

Original: JavaScript-Snake by Patrick Gillespie (patorjk/JavaScript-Snake, MIT), vendored unmodified in
`originals/snake` (`src/index.html` the page, `src/js/snake.js` the game, `src/js/init.js` the set-up, `src/css` the
themes; the TuiCss fonts, `package-lock.json`, `.all-contributorsrc` and a `Thumbs.db` are left out, see `NOTICE`).
The page loads `js/snake.js` and `js/init.js` as plain scripts, so it runs without its Parcel build. That build
(`npm start` in the original) is not used here, and it would stop at the left-out fonts, which `src/index.html` preloads. The port in
`ports/web/snake.mjs` was written from this page and from reading the original's rules, not by translating them line
by line. "Snake" is the generic name of the game.

## What was recorded

The page runs unmodified in headless Chrome (`driver.mjs`), opened from `file://`. Only its inputs are replaced:

- **Clock.** `new Date()`, `Date.now`, `performance.now`, `setTimeout`, `setInterval` and their `clear` functions are
  faked as for Paddles: the parts of an input happen first, then the clock moves by `dt` ms from 1000000, timers fire
  at their due time in due order (ties: scheduled first), and a `late` step jumps to the end first and fires every
  timer that came due once. The game only uses `setTimeout`.
- **Random.** `Math.random` is a seeded generator; every value handed out is saved as `tape`.
- **A desktop.** The browser context has no touch and a fine pointer, so `matchMedia("(pointer: coarse)")` is false:
  `adjustSpeedForDevice` leaves every speed as it is, the on-screen pad stays hidden and takes no room (the recorder
  stops if the page ever sees a coarse pointer). The speeds below are the desktop ones; on a touch device the original
  doubles each of them.
- **No network.** Every request that is not a local file is aborted. The Google Analytics tag in `src/index.html` is
  commented out in this version of the original, so nothing is sent anyway; the block makes sure no request can change
  a trace.
- **The window size** is part of the case (`viewport`); it sets the board size and never changes during a case.

The page keeps its snake in a local variable, so the driver pre-sets `window.SNAKE` with a setter that wraps
`SNAKE.Snake` to remember `this`, then runs it unchanged. The board is the page's own `mySnakeBoard`.

Keys are real key presses from Playwright's keyboard, so they reach whatever has focus, with the browser's own default
actions (Enter on a focused button clicks it). A mode is chosen by setting the mode list and sending it a `change`
event, as the list would after a person picks an option; the focus does not move to the list. A click is a `click()`
on a visible dialog button.

A case is `{game, name, seed, clock0, viewport, tape, inputs, trace}`. An input is
`{dt, keys?, mode?, click?, late?}`, applied in that order: the mode, the click, the keys, then the clock. `keys` is an
ordered list of `+key` (down) and `-key` (up), key one of `ArrowUp ArrowDown ArrowLeft ArrowRight w a s d Space Enter
Escape x`; `mode` one of `Easy Medium Hard Impossible Rush`; `click` one of `play` (the welcome dialog), `again` (the
"you died" or "you win" dialog) and `ok` (the high score message). `trace[0]` is the state after load, `trace[i]` the
state after `inputs[i-1]`.

The inputs come from scripted players and bots that look only at the previous state (`record.mjs`).

## State that is compared

```
{board,           0 waiting (a dialog is up), 1 ready (an arrow starts), 2 playing
 paused, speed,   speed: ms per move
 mode,            the mode list's choice
 length, body,    body: [row, col] from head to tail; a part not on the board yet is [-1, -1]
 food,            [row, col] where the food is drawn
 grid,            the board inside the wall, one string per row: "." free, "#" snake, "*" food
 dialog,          "welcome", "died", "won" or null
 alert,           the high score message's text, or null
 focus,           "body", "area" (the board) or "ok" (the message's button)
 shown,           [the "Length" label, the "Highscore" label]
 best,            the high score saved in localStorage
 timers}          due times of the pending timeouts, ms after clock0
```

Rows and columns count from the wall: the wall is row 0 and column 0, the board is rows `1..R` and columns `1..C`.
Numbers are compared exactly (`lib/compare.mjs`).

## Constants

| | |
|---|---|
| board | from the window `W x H`: `w = W - 20`, `C = (w - 40 - w mod 20) / 20` columns; `h = H - 20`, `R = (h - 60 - h mod 20) / 20` rows (the field is also capped at 250 x 20 px less the edge, which only windows over 5,000 px reach). 200 x 200 gives 7 x 6, 800 x 600 gives 37 x 26 |
| start | the head at row 2, column 2, length 1 |
| speeds (ms per move) | Easy 100, Medium 75, Hard 50, Impossible 25, Rush 110; **80 before any mode is chosen or any game is lost** |
| growth | 5 parts per meal |
| Rush | each meal takes 5 ms off while the speed is above 30, so it stops at 30 |
| food search | gives up on its 20,001st try (that is how a full board is won) |
| key codes | left 37 / A 65, up 38 / W 87, right 39 / D 68, down 40 / S 83, Space 32, Enter 13, Escape 27 |
| focus timer | 10 ms after a mode is chosen |

## Randomness (the tape order)

Two numbers per try when food is placed: `row = floor(random() * (R + 1)) + 1`, then
`col = floor(random() * (C + 1)) + 1`. The ranges reach one past the board, into the bottom and right walls. A try is
repeated while the cell is not free (wall, snake or old food), so the count per meal depends on the snake. The first
try is always made (the search starts at the wall corner). The count goes up after each try and the search gives up once it
is over 20,000, so the 20,001st try (numbers 40,001 and 40,002) is drawn but its cell is never looked at. Food is placed when the page loads, at every "play again", and at every
meal. A port that draws once per meal fails on `tapeUsed`.

Nothing else draws a number: the theme list (it would put a random number in a style sheet's URL) is never used.

## Order of operations in one step

An input: the mode (if any), the click (if any), each key event in order, then the clock moves and the timers fire.

### Placing food

If the old food cell still holds food it is cleared. Then tries as above until a free cell; that cell becomes food
and the food is drawn there. On giving up nothing changes (the food stays drawn where it was).

### Setting up a board (load and "play again")

A new grid (wall all round, the rest free), food placed, the board's key handler set to "ready", **then** the start
cell is marked as snake. "Play again" first puts the snake back to its start (only the head, length 1) and the
"Length" label to 1.

### A move (a timer, every `speed` ms while a game runs)

1. Paused: schedule the next move in `speed` ms and stop.
2. The tail part becomes the new head. If its old cell is marked (snake), that cell is freed; a part not on the board
   yet frees nothing.
3. Direction: if a direction is set (not "none"), it becomes the last move, and a queued direction (if any) becomes
   the direction and the queue empties.
4. The new head goes one cell from the old head in the last move's direction.
5. The cell there: free: mark it snake, schedule the next move. Snake or wall: the game is lost (below). Food: mark it
   snake and eat (below); if no food could be placed the game is won (no more moves), else schedule the next move.

### Eating

Five new parts are added at the tail, not on the board yet (each later move puts one on the board as the tail stays).
The "Length" label shows the new length, and the "Highscore" label too when the length is above the saved best. Food
is placed. If that worked and the mode is Rush and the speed is above 30, the speed drops by 5.

### Turning

A key with a direction (arrows and WASD; any other key means "none") while the snake is alive and not paused:

1. If the direction differs from the last move, the key's direction is queued (replacing the queue; "none" too).
2. If the key's direction is not the reverse of the last move, or this is the game's first key, it becomes the
   direction. "None" counts as the reverse of "right" (the codes are up 0, right 1, down 2, left 3, none -1, and two
   directions are reverses when they differ by 2).

### The end of a game

Lost: the speed goes back to the chosen mode's speed. Won: the speed stays. Either way the snake is dead, then if the
length is above the saved best, the best is saved and the high score message opens with the old best in it
(`Congratulations! You have beaten your previous high score, which was N.`), its OK button takes the focus, and the
dialog waits until the message closes. Otherwise the dialog ("you died" or "you win") opens at once. The dialog sets
the board to waiting. Nothing resets the "Highscore" label.

### Keys, clicks and focus

A key goes to what has focus: `body` at load and after the message closes (when the button had the focus), `area` (the board) after a game is started
or played again, `ok` while the message is open. A mode choice moves the focus to the board 10 ms later, whatever has
it then.

Key down:

- on `ok`: Enter clicks it (closes the message).
- on `area`, while the board's handler is "ready": in the ready state, an arrow or WASD key starts a game: the
  handler becomes "playing", the snake comes alive with its first-key flag set and its queue empty, the key turns it,
  the board is playing, and **the first move happens at once**. Every other key, or any key in another state, does
  nothing.
- on `area`, while the handler is "playing": Space toggles pause unless the board is waiting; then the key turns the
  snake (Space and every other key mean "none", so unpausing turns the snake to "none").
- on `body`: nothing.

Key up, in this order:

1. Space or Enter, the board waiting, "you died" or "you win" open, and the focus not on `ok`: play again (board set
   up, board ready, focus on the board).
2. Space, Enter or Escape while the message is open: it closes, its dialog opens, and the focus goes to `body` only if the OK
   button had it (removing a button that has no focus moves nothing: after a mode choice the 10 ms timer has put the focus
   on the board, and it stays there).
3. Space or Enter while the welcome dialog still listens and the focus is on `body` (the board swallows key-ups):
   the welcome dialog closes for good, the board is ready, the focus goes to the board.

Clicks: `play` closes the welcome dialog as above; `again` plays again; `ok` closes the message (the focus moves to `body`
only if the OK button had it, as in rule 2).

The direction, the last move and the queue are not reset between games; only the first-key flag and the queue are,
when a game starts. The last move is "right" at load.

## Quirks

- The first food can land on the start cell: the board is set up before the start cell is marked, and marking it
  hides the food. The food stays drawn there, the grid has no food, and the snake can never eat in that game. Seen at
  load (case `food-under-snake`) and after "play again".
- The first speed is 80 ms, not the 75 of Medium, which the mode list shows; it becomes 75 after the first lost game.
- Winning keeps the speed: after a Rush win the next game starts at the speed the last one ended on.
- Enter on the high score message does two things: its key down clicks OK (the message closes, the dialog opens and
  the focus goes to `body`), and its key up then plays again. Space and Escape only close the message.
- Hiding the page while the high score message is open pauses the dead snake: the page pauses every board but the
  waiting one, and with the message open the board is playing. (The original installs its visibility listener only after
  the first direction key, so it does not pause if the page is hidden before that key.) "Play again" does not clear the pause, so the next game starts
  paused: the first arrow key starts it but the snake does not move, and arrows do nothing until Space unpauses. The
  original page does the same. No recording hides the page (see "Not modelled"), so this was checked against the
  original page by hand only.
- After a mode is chosen on the welcome dialog, Space and Enter no longer start: the focus is on the board, which
  swallows the key up, and the board ignores keys while waiting. Only the Play button starts.
- Unpausing with Space turns the snake to "none" unless it was going right, and while a turn is still waiting it also
  replaces the queued direction with "none". The snake goes on in its last direction. Any other key that is not a
  direction does the same while playing.
- The game is won when food cannot be placed, which on a full board means 40,002 numbers are drawn after the last
  meal.
- The parts that leave the snake at "play again" are never reused (the original concatenates them into a list it
  throws away); new parts are made as needed. Nothing in the state shows this.

## Not modelled, and why that is safe

- **Drawing, themes and the layout** of the dialogs and labels: they only read the game. The theme list is never used.
- **The window being resized**: the original sets the board up again on `resize` (mid-game too). The window size is
  fixed per case.
- **Hiding the page** (`visibilitychange` pauses it): headless pages stay visible.
- **Touch** (the on-screen pad and its doubled speeds): pinned to a desktop, see above.
- **The AI hook** (`moveSnakeWithAI`, used only by `ai-example.html`): `init.js` does not set it.
- **The Full Screen button**: it calls the browser's full screen API only.
- **Key auto-repeat**: the recorder sends each key down once; holding a key does nothing more in this game.

## Coverage

Read off the traces by `analyze()` in `record.mjs` (independent of the port). 21 cases, 134,800 inputs, 134,821
states, created by `rea-games record snake` (cases are stored gzipped, 2.4 MB):

| | |
|---|---|
| windows (board in cells) | 200 x 200 (7 x 6), 240 x 240 (9 x 8), 517 x 433 (22 x 17, both sizes leave a remainder), 640 x 480 (29 x 20), 800 x 600 (37 x 26), 1280 x 720 (61 x 32) |
| games / meals | 425 / 1,832 |
| games lost in the wall / in the snake / won | 279 / 124 / 3 (one in Medium on 7 x 6, two in Rush on 9 x 8; one shows "you win", two go straight on with Enter) |
| longest snake | 221 |
| speeds while playing | every mode; Rush down to 30; the 80 ms start; a Rush win's 30 ms carried into the next game |
| high score messages | 66, closed with Enter 21 (20 of them also played again on the key up), Escape 17, the OK button 15, Space 13; 340 games ended with no message |
| welcome dialog stuck after a mode choice | 3 times Space was let go on the board and nothing started; then Play was clicked |
| pauses / mode choices | 71 / 163 (on the welcome dialog, the end dialogs and the pause screen) |
| food under the snake at the start | 8 games (at load and after "play again") |
| two or more direction keys between two looks | 749 steps |
| keys that are not directions while playing | `x`, Escape and Enter (cases `pauses`, `quick-fingers`); arrows while paused |
| keys split over two steps | down in one step, up in a later one (case `ladder-split-keys`) |
| dt values | 8, 10, 12, 16.667, 20, 33, 50, 75 and 100 ms (fixed per case and mixed per step), plus 279 late steps of 40 to 495 ms |

Breaking the port on purpose made `verify` fail with a trace difference each time: growth per meal 5 -> 4 (20 of 21
cases failed), Enter on the high score message not clicking OK (15 of 21), the food search's row range one short
(21 of 21).

## Not covered

- The food search giving up while free cells are left (20,001 misses in a row): only full boards gave up.
- The 10 ms focus timer firing while the high score message is open, which would let Space pause a dead snake, and what
  the message's closing then does to the focus (rule 2 above): no recording chooses a mode while the message is open.
- Resizing the window, hiding the page, touch and the on-screen pad (see "Not modelled").
