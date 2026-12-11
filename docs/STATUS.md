# Status

What works today and how it was checked. Numbers are what `node bin/rea-games.mjs verify all` printed on the day this
was written (Linux container, Node 22, Chromium from Playwright). Nothing here was run on macOS. Sections measured on Windows say so (Bricks, Paddles,
Cruel Mines, Snake, Rocks and the 2048 Unity port).

## Verified

| Game | Port | Cases | Inputs / frames | Result |
|---|---|---|---|---|
| 2048 | web (JS) | 19 | 24,044 inputs | all identical |
| 2048 | Rust (`game2048-core` through `game2048-runner`) | 19 | 24,044 inputs | all identical |
| 2048 | Godot 4.4.1 (GDScript, headless) | 19 | 24,044 inputs | all identical |
| 2048 | Unity (C#, `dotnet` runner, no editor) | 19 | 24,044 inputs | all identical |
| Dino | web (JS) | 29 | 63,000 frames | all identical, exact comparison |
| Dino | Godot 4.4.1 (GDScript, headless) | 29 | 63,000 frames | all identical, exact comparison |
| Dino | Rust (`dino-core` through `dino-runner`) | 29 | 63,000 frames | all identical, exact comparison |
| Canvas Bird | web (JS) | 30 | 68,409 frames | all identical, exact comparison |
| Canvas Bird | Godot 4.4.1 (GDScript, headless) | 30 | 68,409 frames | all identical, exact comparison |
| Canvas Bird | Rust (`bird-core` through `bird-runner`) | 30 | 68,409 frames | all identical, exact comparison |

Comparison is exact (no rounding, no tolerance) and also requires the port to use exactly the recorded random numbers.

**The check was shown to fail** when a port is broken: 2048 (spawn odds 0.9 to 0.8: 3 of 19 pass; win threshold changed:
3 cases fail), Canvas Bird (jump speed, collision window, 30 fps gate: 6, 16, 5 of 30 pass), Dino (gravity, head-box
width, gap factor, flying-obstacle speed, an extra acceleration on the crash frame: 28, 3, 28, 7 and 21 cases fail).

**Dino cosmetic randomness cannot change the trace**: `node games/dino/record.mjs --visual` replays every case with two
other seeds for clouds, stars and blinking; traces and tapes were identical.

## Playable pages

`docs/play/*.html` are single files made by `node scripts/bundle.mjs`. 2048 was opened from `file://` in headless
Chromium without console errors and played a few moves. Dino and Canvas Bird pages were loaded at desktop and phone width
by their authors with no errors; they have not been played by a person. The Blocks page was opened from `file://` in headless Chrome on 2026-11-28 with no console errors; it has not been played by a person. The Blocks web port is verified (36 of 36 cases, see below), and a demo GIF of the port matched 152 of 152 frames.

The Bricks, Paddles and Mines pages were checked by the pull requests that added them. Bricks (#39): played in headless
Chromium for 20 s (keys, countdown, bricks, a lost ball) with no console errors. Paddles (#41): played in headless
Chromium (one player, 18 s, keys) with no console errors. Mines (#61): played in Chromium (easy board, a reveal with a
flood fill, a flag) with no console errors; the pull request does not say whether the browser was headless or a person
played. For none of the three is an opening from `file://` or a game played by a person recorded. Their page tests
(`test/bricks-page.test.mjs`, `test/paddles-page.test.mjs`, `test/mines-page.test.mjs`, `test/mines-touch.test.mjs`)
run the bundled page's script in Node with a stand-in DOM, not in a browser.

## 2048 Bevy port

`game2048-core` through `game2048-runner` is verified (spawn odds 0.9 to 0.8: 3 of 19 pass; win threshold 2048 to 4096: 16 of 19 pass). The Bevy window (2D) is locked to Bevy 0.20.1. On Windows 11 (RTX 4060), Bevy 0.20.1, rustc 1.98.0, release builds, on 2026-12-06 it was run and played: the arrow keys and WASD slide and merge tiles, a mouse drag swipes (six swipes, score 20), R restarts, and 240 key presses played a game to "GAME OVER (R)" in the window title (score 2868) and R started a new one. Not tried: the 2048 tile and K (keep playing), touch, macOS and Linux. The window shows only the board; score, best and the win and game-over messages are in the window title. The tile colours are the web port's own dark palette, not the original's. This port replaced the earlier plain-Rust 2048 runner, which had the same logic and no window.

## 2048 Unity port

The rules are one plain C# file (`ports/unity/Assets/Scripts/Game2048.cs`, no `UnityEngine` types, C# 9 so Unity 6 compiles it). `verify` checks it through `ports/unity/runner`, a .NET 10 console project that compiles that same file, so the Unity editor is not needed. Checked on Windows with .NET SDK 10.0.404: 19 of 19 cases identical. Breaking it showed `verify` fails: spawn odds 0.9 to 0.8: 3 of 19 pass; win threshold 2048 to 4096: 16 of 19; `terminated` ignoring keep-playing: 18 of 19; a merged tile allowed to merge again: 4 of 19; free cells listed row by row: 0 of 19.

The scene (`Assets/Scenes/Main.unity`, Unity 6000.3.13f1, IMGUI only, Active Input Handling left at Input Manager (Old), which IMGUI needs) was built as a Windows player and played with the arrow keys, WASD and R: tiles slide and merge, the score counts and best survives a restart. The win and game-over overlays and the K key were not reached on screen. Not tried: macOS, Linux, other Unity versions, WebGL or mobile builds.

## Dino engine ports: what is and is not proven

- Godot: logic and runner verified. Godot's JSON parser is off by one digit on some decimals, so the runner reads the case text itself. Breaking gravity failed every case. Replacing the JS-style `round` with Godot's own still passed 29/29: the recordings never hit a negative `.5` tie, so that rounding is correct by construction but not covered. The scene (`main.tscn`) was run and played on Windows 11 with Godot 4.7.2 (CI runs 4.4.1), on 2026-12-06, Space (held) jumps, Down ducks, the dino crashed into a cactus and showed "G A M E   O V E R", Space and Enter each restarted, and the HI score kept the best. Frames were looked at. Not tried: Up as a jump key, a run to the speed cap, a pterodactyl, macOS and Linux. None of the four scenes was played on Godot 4.4 itself (the version the issue names and CI uses); they were played on 4.7.2 only, so a difference between the two versions in how a scene draws or takes input would not have been seen.
- Rust/Bevy: `dino-core` through `dino-runner` verified (gravity, pterodactyl speed and rounding breaks all failed). The Bevy front end (`dino-bevy`, 2D only, score in the window title) is locked to Bevy 0.20.1. On Windows 11 (RTX 4060), Bevy 0.20.1, rustc 1.98.0, release builds, on 2026-12-06, the window was run and played: Space (held) jumps, Down ducks (the dino shrinks to a low box), the dino crashed into a cactus and the title read "game over", Space and Enter each restart. Frames were looked at. Not tried: Up as a jump key, a long run to the speed cap, macOS and Linux. Building `dino-runner` does not compile Bevy; running or checking `dino-bevy` needs system packages (Wayland, udev, xkbcommon, Vulkan drivers on Linux).

## Canvas Bird engine ports: what is and is not proven

- Godot: verified. Breaking force, jump speed and the hit-box offset made 2, 6 and 16 of 30 cases pass. Narrowing the hit window by one pixel still passed: pipes always sit at x = 1 mod 3, so that boundary is never reached by any recording (an equivalent mutant, not a check failure). The runner rebuilds JavaScript's shortest-digit number text; one tiny exponent-form value in the recording relies on Godot's own `to_float`, and it matches. The scene was run and played on Windows 11 with Godot 4.7.2 (CI runs 4.4.1), on 2026-12-06, Space and a click flap, the bird crashed into the ground or a pipe and "Click to start game" came back, and a click started a new round. The same Godot 4.7.2 run of `verify` passes 2048 (19 of 19), Dino (29 of 29) and Blocks (36 of 36), but Canvas Bird passes only 8 of 30: the last printed digit of the bird's y position differs (for example the recorded -8.649999999999737 in `bot-50ms`, where the runner on 4.7.2 printed -8.649999999999738), which is a difference between Godot 4.4.1 and 4.7.2 in the number text, not in the rules; CI's 4.4.1 passes 30 of 30 and the runner was left as it is. Frames were looked at. No pipe was passed (the score stayed at 0 in my runs), the crashed bird is not on screen (it has fallen below the ground), and touch was not tried. On Godot 4.4.1 under Xvfb (2026-12-11), a mouse click pushed through the window did not start or flap: the scene's full-window root kept the default `mouse_filter` (stop) and took every click as GUI input (the filter does not touch key presses, so Space is unaffected). The root now sets `mouse_filter = 2` (ignore), and `smoke.gd` sends its clicks through the window: under Xvfb it showed no start with the old filter and a start, a flap and a restart with the new one.
- Rust/Bevy: `bird-core` through `bird-runner` verified (force, fall limit and gap breaks all failed; the same hit-window mutant survives for the same reason). The Bevy window is locked to Bevy 0.20.1; it was run and played on Windows 11 (RTX 4060), Bevy 0.20.1, rustc 1.98.0, release builds, on 2026-12-06: Space flaps, a script that reads the screen and presses Space got 4 pipes (score 4 in the title), the bird then crashed, a click went back to "click to start" and Space started a new round. Frames were looked at. Not tried: a touch screen, macOS and Linux. Score is shown in the window title.

## Blocks (falling blocks)

| Game | Port | Cases | Frames | Result |
|---|---|---|---|---|
| Blocks | web (JS) | 36 | 104,208 | all identical, exact comparison |
| Blocks | Godot 4.4.1 (GDScript, headless) | 36 | 104,208 | all identical, exact comparison |
| Blocks | Rust (`blocks-core` through `blocks-runner`) | 36 | 104,208 | all identical, exact comparison |

Recorded from the unmodified original (MIT) with a fake clock and its random piece bag taped: 142 games, 109 losses, 3,271 locked pieces, line clears of 1, 2, 3 and 4 rows (461, 79, 23, 20), all 28 piece/rotation pairs, 993 blocked rotations. Breaking a piece shape, the speed formula, a rotation rule or the 4-line score made `verify` fail each time on every port (for example 26, 17, 11 and 6 of 36 cases failed on the web port). The demo GIF shows 152 of 152 frames identical, and a separate run matched all 3,500 steps of a case.

Gaps: the original's "second drop in the frame that loses" appears in only 3 recorded frames, and a full top row is never reached. The original has no pause. The Godot scene was run and played on Windows 11 with Godot 4.7.2 (CI runs 4.4.1), on 2026-12-06, Space starts, left, right, up and down move, rotate and drop, a pile reached the top, Space restarted and Esc ended the game; no line was cleared on screen (score 130, rows 0), and the "press space to play" text is drawn over the pile with no "game over" wording. The Bevy window was run and played on Windows 11 (RTX 4060), Bevy 0.20.1, rustc 1.98.0, release builds, on 2026-12-06: Space starts, left, right, up and down move and rotate a piece, a pile reached the top, Space restarted and Esc ended the game back to the "SPACE to play" prompt, and R restarted. No line was cleared on screen (score 190 after dropping pieces, rows 0), and the prompt was drawn straight over the pile with no "game over" wording, so it was hard to read on a full board. The window now draws a dark panel behind the prompt (played to a full pile again after the change with key presses sent to the window: the prompt reads over the pile, which shows through the panel at the edges). The window still has no "game over" wording: `blocks-core` does not say whether the game was lost. Not tried: macOS and Linux. The game is called "blocks" because Tetris is a registered trademark; see `NOTICE`.

## Bricks (brick breaking)

| Game | Port | Cases | Steps | Result |
|---|---|---|---|---|
| Bricks | web (JS) | 37 | 209,600 | all identical, exact comparison |

Recorded from the unmodified original (MIT) with a fake clock that also runs its `setInterval` frame loop and its
one-second launch countdown, the paddle's random start taped, and "Abandon game?" answered by the case: 101 games, 166 balls
lost, 47 games lost, 19 abandoned and 14 abandons declined, 14 levels won (one wrap from the last level to the first),
3,212 bricks hit, all 10 levels played, ball speed up to 314.66 of its 315 cap, 321 late steps of 40 to 500 ms. Breaking
the speed gained per brick, the state a key acts in and the paddle's centre made 35, 35 and 33 of 37 cases fail. These
numbers were measured on Windows (Node 24, Chromium from Playwright 1.65.1), not in the Linux container above.

The play page (`docs/play/bricks.html`) has its own art and six levels of its own; it was played in headless Chromium for
20 s (keys, countdown, bricks, a lost ball) with no console errors. Gaps: touch (dragging the paddle) and window
resizing are not recorded, the canvas is only ever 640 x 480, and no Godot or Bevy port exists yet. The game is called
"bricks" because Breakout is a trademark; see `NOTICE`.

## Paddles (two-paddle ball game)

| Game | Port | Cases | Steps | Result |
|---|---|---|---|---|
| Paddles | web (JS) | 19 | 198,300 | all identical, exact comparison |

Recorded from the unmodified original (MIT) with the same fake clock as Bricks (its frame loop is a `setInterval`),
every serve and every computer prediction taped, and "abandon?" answered by the case: 59 games with 0, 1 and 2 people
(15, 22, 22), 21 played to 9 points, 24 abandoned and 6 abandons declined, 337 points, 1,457 paddle hits (271 with spin),
2,865 computer predictions over levels 1 to 16, 661 late steps. Breaking the acceleration, the spin rule and the
computer's dead zone made 16, 15 and 14 of 19 cases fail. Measured on Windows (Node 24, Chromium from Playwright
1.65.1).

The play page (`docs/play/paddles.html`) has its own art; it was played in headless Chromium (one player, 18 s, keys)
with no console errors. Gaps: the computer's level 0 (behind by 8 points) never happened, and there is no Godot or
Bevy port yet. The game is called "paddles" because Pong is a trademark; see `NOTICE`.

## Mines (mine-finding grid)

| Game | Port | Cases | Inputs | Result |
|---|---|---|---|---|
| Mines | web (JS) | 14 | 628 | all identical, exact comparison |
| Mines | Godot (GDScript, headless) | 14 | 628 | all identical, exact comparison |

Recorded from the unmodified original (MIT) with a fake clock and a taped `Math.random`; jQuery 1.8.3 is served from a
local copy and its two start-up draws are cleared from the tape. The 14 cases cover all three difficulties: 25 first
clicks drew 32 mine maps (7 rejected because the clicked cell was a mine), 4 games won and 15 lost, 133 left and 466
right clicks (flags and chords). Breaking the easy difficulty constant, the chord flag check and a neighbour offset made
8, 1 and 14 of 14 cases fail.

The Godot port (`ports/godot`: `mines.gd` written from `GAME.md`, `runner.gd`) was checked on Windows with Godot 4.7.2
(CI runs 4.4.1): 14 of 14 cases identical, 628 inputs, 642 recorded states. Breaking it on purpose made `verify` fail
each time: drawing rows before columns and dropping the `v > 0` clamp (0 of 14 pass), skipping the first-click redraw
(10 of 14), a timer that drops its millisecond remainder (7 of 14), requiring every flag to sit on a mine before the win
(13 of 14), and counting only real flags in a chord instead of the quirky "unflagged" state (13 of 14). Running past the
end of the tape exits 1 with the runner's message (seen with the rows-before-columns break: the redraw loop then runs
more times than the recording). The flood fill uses an explicit stack, not recursion (the result is the same cells).

The playable Godot scene (`ports/godot/main.tscn` and `main.gd`, its own flat-shape art) plays `mines.gd` unchanged: a
subclass in `main.gd` replaces only `rng()` with Godot's `randf()` instead of the tape. 1, 2 and 3 or a click on a button
pick the difficulty, a left click opens, a right click flags or unflags a hidden cell or chords on an open number, R starts
a new board and M or Escape goes back to the start screen. It was run with Godot 4.4.1 on Linux on 2026-12-11, not played
by hand: `smoke.gd` loads the scene and pushes key and mouse events through the window's input, headless and under Xvfb
(a virtual display), and printed a Medium board whose first
click was safe, a flag set and taken off (the cell then holds the quirky "unflagged" 0), the timer at 2 after 2.5 seconds,
a chord that opened 14 cells, a loss with the timer stopped, a win after flagging every mine ("You won! :D"), R, M, 3,
Escape and 1, and a click off the board ignored. Three frames (start screen, a board with flags at 3 s, the lost board
with every mine shown) were rendered under Xvfb with the OpenGL driver and looked at. The scene's root sets
`mouse_filter = 2` (ignore): with Godot's default, the full-window root swallowed every click before `_unhandled_input`
under Xvfb (the difficulty stayed 0 after a click on Medium), while the headless run did not show it. `verify mines --port godot` on the
same 4.4.1 printed 14/14 cases identical, 628 inputs, 642 recorded states. Not tried: a real mouse and window, Windows,
macOS, and Godot 4.7.

The play page (`docs/play/mines.html`) draws its own tiles, numbers and flags; it was played in Chromium (easy board,
a reveal with a flood fill, a flag) with no console errors. Gaps: the original's animations, its image drawing and the
saved high scores are not recorded, and there is no Bevy port yet. The game is called "mines" because
Minesweeper is a trademark; see `NOTICE`.

## Cruel Mines (mines decided as you play)

| Game | Port | Cases | Inputs | Result |
|---|---|---|---|---|
| Cruel Mines | web (JS) | 14 | 3,163 | all identical, exact comparison; the solver's layouts come from the case |

Recorded from the unmodified original (MIT) with a fake clock, a taped `Math.random`, and the mine layout its SAT
solver (MiniSat compiled to JavaScript) returned for each question written down as a second tape (`shapes`). The port
works out every fact the game decides with (which question each click asks, the per-cell facts in `hints`, the hint
texts) with its own exact count, no SAT solver, and checks every recorded layout against its own rules before using
it. It does not choose the layout: `node games/cruel-mines/solver-choice.mjs` shows the choice changes the board
(678 of 1,624 safe reveals would show another number with another layout that fits) and is not a property of the board
(the same formula with its clauses reversed gives MiniSat's layout back in 857 of 1,790 questions). See
`games/cruel-mines/GAME.md`. The 14 cases: 41 boards from 1 x 6 to 30 x 30, 37 games won, 109 lost and undone, 307
forced guesses, 292 chords, 197 hints. Breaking the hint time (1000 to 1200 ms), the forced-guess rule and the shuffle
index made 2, 14 and 14 of 14 cases fail; removing the quirk the original has in its off-boundary flag hint made 1
fail. Measured on Windows (Node 24, Chromium from Playwright).

The play page (`docs/play/cruel-mines.html`) draws its own tiles, numbers, flags and mines and picks its own layouts;
it was opened from `file://` in headless Chromium and played (reveals, a loss, undo, a flag, the hint, a board size)
with no console errors. Gaps: the original's settings (allow guessing anywhere, safe mode, countdown, debug),
double-click and touch are not recorded, and there is no Godot or Bevy port yet. The game is called "cruel-mines";
see `NOTICE`.

## Snake

| Game | Port | Cases | Inputs | Result |
|---|---|---|---|---|
| Snake | web (JS) | 21 | 134,800 | all identical, exact comparison |

Recorded from the unmodified original (MIT) with a fake clock that runs its `setTimeout` move chain, every food
placement taped (two numbers per try, retried while the cell is taken), real key presses that go where the focus is,
and the page pinned to a desktop (no touch, so no doubled speeds) with every network request blocked. Six window sizes
give boards from 7 x 6 to 61 x 32 cells: 425 games, 1,832 meals, 279 deaths in the wall and 124 in the snake, 3 boards
filled and won (one in Medium, two in Rush), the longest snake 221, every mode, Rush down to its 30 ms floor, 66 high
score messages closed with Space, Enter, Escape and the OK button, 71 pauses, 163 mode choices, 8 games whose food
landed under the snake at the start, 279 late steps of 40 to 495 ms. Breaking the growth per meal (5 to 4), Enter on
the high score message (not clicking OK) and the food search's row range (one row short) made 20, 15 and 21 of 21 cases
fail. Measured on Windows (Node 24, Chromium from Playwright 1.65.1).

The play page (`docs/play/snake.html`) draws its own board, snake and food; it was opened from `file://` in headless
Chromium and played (Easy, two meals, a pause, a crash into the wall, the new-best message closed with Escape and a new
game started with Enter) with no console errors. The demo GIF shows 117 of 117 frames identical (700 of 700 steps).
Gaps: window resizing, hiding the page and touch are not recorded, and there is no Godot or Bevy port yet.

## Rocks (space rocks)

| Game | Port | Cases | Inputs | Result |
|---|---|---|---|---|
| Rocks | web (JS) | 12 | 44,100 | all identical, exact comparison |

Recorded from the unmodified original (MIT) with a fake clock and `requestAnimationFrame`, the play stream of
`Math.random` taped and the two cosmetic callers (exhaust flicker, explosion lines) on their own stream: replaying every
case with two other cosmetic seeds gave 24 of 24 identical tapes and traces. The 12 cases: 26 games, 15 game overs, 56
ship deaths, 4 waves cleared, 57 / 125 / 232 big, middle and small rocks broken, 30 saucer appearances (9 shot down,
248 saucer shots), frame times from 8 to 100 ms plus stalls of up to 400 ms, 11 stops and 10 resumes (2 double resumes,
which leave two frame loops running). One case catches the original's crash (the ship hit twice in one look throws and
stops the frame loop, and the canvas keeps the ship's transform for every later hit test) and restarts it with pause
and resume. Breaking the thrust constant, the saucer's tie branch and the shot's start offset made 10, 7 and 10 of 12
cases fail; using Node's own `Math.sin` and `Math.cos` (Chrome's are correctly rounded, Node's are not) made 7 of 12
fail, and dropping the leftover transform 1 of 12. Measured on Windows (Node 24, Chromium 159 from Playwright).

The play page (`docs/play/rocks.html`) has its own art (rocks, ship, saucer, explosions) and touch buttons; it was
opened from `file://` and played in headless Chromium (12 s of turning, thrust and fire, pause and resume, and a phone
width start with the Fire button) with no console errors. Gaps: the saucer hit while testing an old outline, two errors
in one page, touch controls of the original and any canvas size other than 780 x 540 are not recorded, and there is no
Godot or Bevy port yet. The game is called "rocks" because Asteroids is a trademark; see `NOTICE`.

## Capacitor app (Android)

`apps/capacitor` wraps the 2048, Dino, Canvas Bird and Blocks play pages in a Capacitor 9 app. `scripts/sync-web.mjs` copies
the play pages of the games in its `GAMES` list (those four) from `docs/play/` into `www/` byte for byte; the other six play
pages are not in the app. `test/capacitor-sync.test.mjs` checks that `www/play/` holds exactly the `GAMES` pages and that each
copy matches its source. A start page lists the four games, so `verify all --port web` (all 10 games identical on 2026-12-06) covers the game
logic the app runs. No game file was changed.

Built and run on Windows 11 with Gradle 9.8.2, JDK 21 and the Android 15 (API 35) Pixel 8 Pro emulator, on 2026-12-06. Tried with
touch (adb taps and swipes, screenshots in the pull request): the start page opens each game; 2048 played by swipe to "Game over";
Dino jumped by tap, crashed, and restarted by tap (the Hold to duck button was held once; the ducking dino was not looked at);
Canvas Bird flapped by tap and fell to the ground; Blocks started by tap, moved, rotated and dropped with the four pad buttons,
reached "Game over" and restarted by tap. The Back button goes from a game to the start page, and leaves the app from the start
page (it left the app straight from a game before `MainActivity.java` handled it). Not tried: iOS (no project, no Mac), a real
phone, other Android versions or screen sizes, landscape, audio (the pages have none), touch on the Canvas Bird pipes (no pipe was
passed), Dino's pterodactyls and a Blocks line clear. The pages are centred in a tall window, so a phone shows empty bands above and
below the game. The app icon and splash are Capacitor's defaults.

## Gaps (read before quoting any number)

- **Coverage is what the cases hit.** Dino: only 7 crashes into the flying obstacle, none while speed-dropping; no
  touch/mouse input, blur/focus, other canvas widths, or a restart in the frame right after a crash. Canvas Bird: 11 hits on
  the bottom pipe, no hit where the pipe in range is not the "next" one, at most one click per frame, dt between 8 and
  100 ms. 2048: sizes other than 4x4 and animations are not modelled.
- Dino cap-speed runs are rare (3 of 29 cases) because they need about 3,500 frames without a crash.
- The Dino and Canvas Bird originals are small copies of open-source projects (see `NOTICE`), not the commercial games.
- Dino's first key press starts a second update chain in the original (two updates per frame); the port reproduces it.
  It was found by comparing, and is written up in `games/dino/GAME.md`.
- Godot and Bevy ports now exist for 2048, Dino, Canvas Bird and Blocks (see the tables above); Mines also has a Godot runner and a playable scene (see the Mines section); Bricks, Paddles, Cruel Mines, Snake and Rocks have a web port only, and Unity has 2048 only (see "2048 Unity port" above). For 2048, the Godot playable scene (`main.tscn`) was loaded
  headless and fed key presses without errors (`smoke.gd`, like the other three), and was played on Windows 11 with Godot 4.7.2 (CI runs 4.4.1), on 2026-12-06, the arrow keys and WASD slide and merge tiles, R restarts, and 500 key presses played a game to "Game over" (score 2304) and R started a new one. Frames were looked at. Not tried: the 2048 tile and K, macOS and Linux. Godot 4.4.1 was downloaded from the
  official release and checked against the published SHA-512 before use. Breaking the GDScript port (spawn odds, win
  threshold) made 3 and 16 of 19 cases pass, so the check bites there too.
- Cases are stored gzipped (`rea-games pack`).
- Agent plugin manifests: `.claude-plugin` (Claude), `.codex-plugin` (Codex), and `.agents/plugins/marketplace.json`
  (agent-agnostic marketplace). `test/plugin.test.mjs` keeps both `plugin.json` versions equal to `package.json`.
  They have not been installed end-to-end here.
- CI ([`.github/workflows/verify.yml`](https://github.com/erkamyaman/rea-games/actions/workflows/verify.yml)) runs on every push; recent runs on `main` pass.
