# Pitfalls

Mistakes already made in this repository, each with the rule that prevents it. Add one in the same change whenever a
mistake is worth not repeating.

**The landing page could omit a game or keep old verification counts while tests passed.** Check its cards against
the games with a play page, and derive each card's case and input counts from `loadCases`, not another copied table.
`test/play-links.test.mjs` reports missing, duplicate and unknown cards and stale counts together, naming each game.

**A fixture with wrong tile positions made the original misbehave.** 2048 moves tiles by their own `x`/`y`, not by their
place in the grid, so a saved game built with every `position.x = 0` produced a trace no sane port could match. Build
fixtures so every field agrees with the cell it sits in, and look at a few steps of each hand-made case.

**A stale snapshot was recorded as truth.** 2048's `keepPlaying` never calls the actuator, so the last actuated state
still said "terminated" and the port correctly said it was not. Read state from the live game object, not from the
last callback.

**Comparing JSON as text failed a correct Rust port.** `serde_json` sorts keys, JavaScript keeps insertion order, and every
case "differed". Compare parsed values (`lib/compare.mjs`), never `JSON.stringify` output.

**CI never reached `verify all`.** The Godot checksum line turned `<hash>  Godot_v...zip` into `<hash>   godot.zip`
(three spaces), so `sha512sum -c` looked for a file named ` godot.zip` and every run failed before any port was replayed.
Replace only the file name in the sums line, and look at a new workflow's log for the `verify` output, not just its
colour.

**A deliberate break crashed the port instead of failing the check.** Breaking Bricks three ways first showed
`port exited 1` for every case, and one of the three edits had left a name undefined, so that failure proved nothing about
`verify`. Read the reason for each failure: a broken port should fail with `trace differs at ...` or a tape count, not an
error from the edit itself.

**A play page drew nothing after bundling.** `scripts/bundle.mjs` took a module's exports from the first name on each
`export const` line, so `export const W = 640, H = 480` exported `W` only, `H` was `undefined` in `docs/play/paddles.html`
and the canvas had no height, with no error. `scripts/exported-names.mjs` now keeps every name (see the multi-name
export entry below); open the bundled page, not only `ports/web`.

**`in` found keys the port never printed.** `firstDiff` checked `k in a`, which is true for inherited names, so a port
that printed a `constructor` key was reported as `.constructor: undefined != 1` instead of a missing key. Check own keys
with `Object.hasOwn`; `test/compare.test.mjs` covers it.

**One failing build hid every other result.** The exception from a port's build ended `verify all`, so on a machine
without cargo nothing after `2048 / bevy` was checked and there was no summary. A port that cannot run is that port's
failure (`verifyGames` in `lib/verify.mjs`); the run goes on and ends with one line per port.

**`new` promised a play page it never wrote.** `game.json` pointed `ports.web.play` at `ports/web/index.html`, but
`scaffold` only made the folder, so `scripts/bundle.mjs` failed with ENOENT on a freshly scaffolded game. When a command
writes a manifest, it writes every file that manifest names; `test/scaffold.test.mjs` now checks each path in `game.json`.

**A check that cannot fail looks like a pass.** After a port is green, break it three ways (a constant, a branch, an
offset) and watch `verify` fail each time; otherwise the cases may not reach the code you think they do.

**A port rename left stale references behind.** The plain-Rust 2048 runner was replaced by the Bevy port, but
CONTRIBUTING.md, the `verify` help text and the `package.json` exclusions still named the `rust` port. When a port is
replaced, grep for the old port name across docs, help text and packaging lists in the same change.

**The bundler dropped every name after the first in a multi-name export.** `export const W = 10, H = 20;` came out of
`scripts/bundle.mjs` as a module returning `W` only, so `docs/play/blocks.html` read `H` as `undefined` and the board
never drew its settled cells or grid lines. `verify` stayed green because it replays the logic, not the published page.
`scripts/exported-names.mjs` keeps every binding (commas count only at depth zero) and `npm test`
checks it; after regenerating `docs/play/`, open the changed pages and look at them.

**The bundler treated an export list as a block.** `export { B, C }` lost its names and became `{ B, C };`, which is
valid and does nothing, so `docs/play` loaded with `undefined` and `bundle.mjs` still exited 0. `export { B as D }` became
`{ B as D };` and the page threw `SyntaxError`. `scripts/exported-names.mjs` keeps a local list, including `B as D` as
`D: B` and a list split over several lines, and removes that statement before stripping `export`. `export … from`,
`export *`, `export default` and an indented `export` have no local binding the page can return. `bundle.mjs` exits 1
and names the module and the line. `npm test` covers both.

**A relative PLAYWRIGHT_PATH failed to load.** Node's `createRequire` treats bare paths as package names
and resolves `./` paths from `lib/playwright.mjs`. To use the working directory, `playwrightPlaces()` now
calls `path.resolve` on relative values, and `test/playwright.test.mjs` covers a relative path.

**One driver ignored PLAYWRIGHT_PATH.** Four drivers each had a copy of the Playwright lookup, and Dino called
`require("playwright")` itself, so with Playwright installed outside the repository `record dino` failed with Node's
"Cannot find module" while the others worked. Every driver loads it with `loadPlaywright()` from `lib/playwright.mjs`,
and `test/playwright.test.mjs` checks each `games/*/driver.mjs` for it.

**A crashed port showed only the Node.js version line.** `verify` reported the last two lines of a crashed port's stderr,
and Node ends an uncaught error with its stack, a blank line and `Node.js vNN`, so the error never showed up. Dropping the
blank and version lines is not enough, because the last two lines are then stack frames. Taking the first stack is not
right either, because a port may log an error before the one that ends it. `crashReason` starts from the last message
line and adds the first frame of the stack under it. A message can go on in lines that are not indented
(`new Error("boom\ndetail")`, an `assert.deepStrictEqual` diff), so from there it goes up to the line where the error
begins, `Error: boom` or `AssertionError [ERR_ASSERTION]: ...`, but not past an earlier stack. Check a message taken from
another program's output against what it really prints. Rust panics hit the same trap because a trailing
`RUST_BACKTRACE=1` backtrace hint pushed the panic location out of the last two lines. `crashReason` drops only that
standard hint, keeping location and message.

**A port matched the hint text everywhere but one press.** Cruel Mines' port computed "could a flag off the boundary be
on an empty cell" exactly, and 13 of 14 cases passed. The original builds that question as a cardinality counter over
the cells it had not decided before the last move, and when the count asked for is past the counter's end it drops
the condition and answers yes. When one step in a hundred differs, read the original's encoding of that one question
before calling the recording wrong; it is usually a quirk the port must keep (here, the solver's memory of decided
cells).

**Third-party libraries can consume `Math.random()` before the game starts.** jQuery 1.8.3 calls `Math.random()` twice during initialization, which prepended two stray draws to `tape` and shifted every mine placement. Reset the RNG tape after page load finishes so `tape` records only calls from the game itself.

The export scanner missed a regex after `typeof` when a comment came between them. It also mistook the end of a
Unicode identifier for a keyword. When deciding whether a slash starts a regex, use the last token after skipping
comments and read the whole identifier.

**A generated play page can hide a source-page fix.** `docs/play/*.html` is built from each game's
`ports/web/index.html`; change the source page, run `node scripts/bundle.mjs`, and review the generated result instead
of editing it by hand.

**A valid import can have a trailing comment.** An import line may end with `//` or a same-line `/* … */` comment;
when inlining it, preserve that trailing text instead of leaving the `import` in the generated plain script.

**Valid JSON is not necessarily valid port output.** Check that a port result is an object with a `trace` array and a
numeric `tapeUsed` before comparing it; otherwise a malformed result can crash verification or turn into an unreadable
root-level diff.

**A flag with no value came back as `true`, and the code read that as "no port".** `--port` at the end of the command line made the option parser return `true`, so `verify` ran every port, including the slow Bevy build. A value is now required (`--port web` or `--port=web`); a missing one, or one followed by another flag, exits 2, and unknown flags after `verify` are rejected instead of being taken as a game name.

**Mines needs a reveal before flagging is possible.** When Flag mode is active on a fresh or reset board, send
the first tap as a reveal. The timer starts on that reveal, and subsequent taps can toggle flags.

**A missing folder is not an empty folder to `readdirSync`.** Reading a directory that does not exist throws
a raw ENOENT; check `existsSync` first when "not there yet" is an expected state, so the caller can print its
readable message instead of a file-system error.

**A broken `game.json` failed with the parser's message and no file name.** `JSON.parse` on a truncated manifest
printed only `Unexpected end of JSON input`, so `list`, `record`, `pack` and `verify` gave no clue which game was
broken. Wrap the parse in `loadGame` and report the path relative to the repository, keeping the parser's message;
when several files can fail the same way, name the one that failed.

**A landmark wrapper changed the layout of the page inside it.** A semantic `<main>` must stay in the accessibility tree, so avoid `display: contents` on the landmark. Use a real flex layout, let the page grow and scroll when its contents need more height, and set fixed-size game wrappers to `flex: 0 0 auto` so headings do not distort the canvas.

**Node's `Math.sin` is not the browser's.** Chrome returns the correctly rounded sine and cosine; Node's are one unit in
the last place off for about 1 angle in 30 (434,412 angles compared, Chrome 159 against Node 24). The first Rocks port
used `Math.sin` and `Math.cos` and 10 of 13 cases failed at the ship's speed by that one unit. A port of a browser game
that turns angles computes its own correctly rounded sine and cosine (`games/rocks/ports/web/rocks.mjs`); the same goes
for `Math.atan2`, which differed too. Check a math function against the browser before trusting it in a port.

**An error inside a canvas `save` leaves its transform behind.** When a game throws between `save()` and `restore()`,
every later drawing and every path built after it runs under the leftover transform. `isPointInPath` still takes its
point in canvas coordinates; what moves is the outline, built under the extra transform. Rocks does that when its ship
is hit twice in one frame, and the port has to put the leftover transform under every later outline to match what the
original finds afterwards (it maps the canvas point back through the whole transform once, which is the same test).

**A key event made in the page skips what the browser does with a real key.** Snake's high score message focuses its
OK button; a real Enter clicks that button on key down (closing the message) and then plays again on key up, while a
`KeyboardEvent` sent with `dispatchEvent` closed the message only. Record with real key presses (Playwright's
`page.keyboard`) when the page has focusable buttons or links, so focus and default actions are part of the recording.

**A play page can swallow the browser's own shortcuts.** Blocks and Bricks called `preventDefault` on every mapped
keydown without checking `ctrlKey`, `metaKey` or `altKey`, so Alt+Left moved the piece instead of going back and
Ctrl+D was blocked on Bricks, where `a` and `d` move the paddle. A keydown with any of those modifiers belongs to the
browser: return before `preventDefault` and before the game sees it. A keyup with a modifier must still release the
key, or a paddle keeps moving on its own (Paddles already does this, issue #202). `test/blocks-page.test.mjs` and
`test/bricks-page.test.mjs` cover it (issue #227).

**A `let best` in the 2048 page would have hidden the best-score box.** The page writes the score with bare
`best.textContent = s.best`, relying on the browser's implicit global for `<b id="best">`. Declaring `let best`
to hold the saved score, as the Blocks, Dino and Bird pages do, shadows that global in the module, so the
assignment throws in strict mode and the box never updates. When a page already uses an element id as a bare
name, keep a persisted value in a differently named variable (`storedBest` here), or look the element up by id.

**A failed best-score write must stay retryable, and a stale tab must not overwrite a higher score.** The
2048 page used to advance its cached best before writing it, so a failed `setItem` was never retried, and it
wrote its own best without looking at what another tab had saved. Re-read the persisted value before writing,
write only `max(persisted, best)`, and advance the cache only after the write succeeds.

**A canvas that never takes focus cannot be played with a keyboard.** Mines' board was a `<canvas>` with no
`tabindex` and no `keydown` listener, so a keyboard user could pick a difficulty and then do nothing. Give the board
`tabindex="0"`, draw a focus cursor only while the board has focus, and send the same `{ type: "click", button, x, y }`
action the mouse sends (arrows move the cursor, Enter or Space reveals, F flags or chords), so the game logic stays
unchanged. Announce the cursor tile through the existing `#live` region from `render()`, so the timer's own renders
cannot clobber it, and only when the text changes. Rebuild `docs/play/` with `node scripts/bundle.mjs` so the
published page gets the fix.

**An unflagged tile still counts as a flag for chords.** Mines' `countsAsFlagForChord` reads `flags[x][y] > -1`,
which is true for an explicitly unflagged tile (`0`), not only a flagged one (`1`). Flagging then unflagging a tile
next to a revealed number makes a later chord overcount and reveal hidden neighbours, including mines. Do not probe
tiles with right clicks in a test: walk the keyboard cursor and read the `#live` announcement instead
(`test/mines-keyboard.test.mjs`).

**A killed `record` left old and new cases side by side, and `verify` said every case was identical.** Recorders wrote
`cases/<name>.json` in place and `rea-games record` removed the old `.json.gz` files only after the recorder returned, so a
kill or a browser timeout mid-run left fresh `.json` next to the old packed copies and `verify` replayed both ("47/47" for
a 36-case game). Recorders now write through `stageCases` (`lib/stage.mjs`), which swaps the cases in only when the whole
run succeeded, and `verify`, `list` and `pack` refuse a case stored as both `x.json` and `x.json.gz`. A new recorder
starts from the `rea-games new` stub; test it with a run that is killed halfway.
Pass `write` a JSON string (such as `JSON.stringify(c)`).

**A port that ignored SIGTERM held `verify` for as long as it liked.** The 120 s limit sent SIGTERM to the runner only, so a
port that ignored it (or a cargo or shell wrapper that started a helper) outlived the limit and the helper outlived
`verify`. Run each port in its own process group and kill the group with SIGKILL at the limit.

**`process.exit()` cut off `verify`'s summary when output was piped.** Output past about 64 KB was still queued when the
process exited, so a reader on a pipe never saw the summary line. Set `process.exitCode` and return; call `process.exit`
only after the writes finished.

**The test suite changed with the shell it ran in.** `FORCE_COLOR=1` (exported by turbo, pnpm and some CI wrappers) coloured
the child processes' output, `crashReason` lost the error line, and three tests failed. Strip colour codes where output is
parsed, and start test children without `FORCE_COLOR`. Guard tests that run write commands (`new`, `record`) belong in a
temporary copy of `bin/` and `lib/`, not the real repository.

**The bundled page was not the module page.** The bundler read exports with a regex over raw source, so `export function
*gen`, non-ASCII names and an `export` line inside a comment or template gave a page that lost or invented a name, and
the bundle was sloppy-mode while the module script was strict. `scripts/exported-names.mjs` now scans source with
comments, strings and templates blanked, bundles are strict, and an import cycle stops the bundle. Run a new bundler
rule against a real ES module, not against the regex's own idea of one.

**A persisted best score was believed without being checked.** `+localStorage.getItem(key) || 0` accepts `Infinity`,
`-5` and `3.7`, so one corrupted or foreign value showed a best that could never be beaten. Accept a stored best only if it
is a finite number at or above 0 and round it down, and advance the cached best only after `setItem` succeeded so a
failed write is tried again. Save a best the screen already shows before New game and on `pagehide`.

**A page timer counted callbacks, not time.** Mines added 100 ms per `setInterval` call, so a throttled or blocked tab
slowed the HUD clock tenfold. Step with the difference of `performance.now()` readings, as Cruel Mines does.

**Per-button interval ids were overwritten by a second finger.** Blocks' pad button kept one `timer` variable; a second
`pointerdown` replaced it, and after both fingers lifted the first interval repeated the move forever. Clear before set,
and test two pointers on one button, not one.

**A blur handler restarted a crashed game.** Dino sent a jump release on window blur and the game treats a jump release
after a crash as the restart. Releasing held keys on blur must not go through a path that has a side effect.

**Bevy's `just_pressed` is one render frame long, and a render frame can run no game step.** At 75 Hz and faster the
fixed-step loop skipped steps, so a click or a key release landed in a frame that dropped it and the dino stayed ducking.
Push key events into the core's queue (`Pacer` in the bird and dino cores) and apply them in order in the first step
that runs; test it with render frames shorter than a step.

**A runner returned instead of failing when the tape ran out.** Cruel Mines' web runner kept counting past the end of the
tape, so a short tape produced a trace instead of an error. Every runner throws on tape underrun and on a missing or
wrongly typed field.

**A GAME.md claim about leftover callbacks was never checked against the traces.** Dino's spec described an update chain
that survived a crash; `rafPending` is 0 in all 44 recorded crashes. When the spec says a callback stays pending, count
it in the recording.

**A release published without the checks that guard it, and could not be re-run.** `release.yml` ran only
`verify all --port web`, so a missed plugin version would have reached npm, and a failed release step could not be
repeated because `gh release create` failed on an existing release. Run `npm test` and `node scripts/bundle.mjs --check`
before publishing, treat an existing release as an update, and compare the published `gitHead` with `$GITHUB_SHA` before
skipping a publish.

**A manifest pointed at files the npm package did not ship.** `docs/game-md.md` and the plugin logo were linked but not in
`files`. `npm pack --dry-run --json` is the check; a `files` list of directories proves nothing.

**A demo script served the whole disk to the network.** Four demos joined the request path to the folder with no
containment check and bound 0.0.0.0. Use `serveDir` from `lib/serve.mjs` (127.0.0.1, refuses paths outside the folder),
find Playwright with `loadPlaywright()`, and close the browser and any server in a `finally`, in drivers too.

**An invalid demo frame interval captured only the last step.** `Number()` can return `NaN` or zero, and neither
makes a usable modulo divisor. Require a positive integer before loading Playwright; use the default only when
the argument is omitted.

**A recovery marker written in place can block recovery, and a half-finished swap can look complete.** `lib/stage.mjs` wrote
`.commit` directly, so a full disk left truncated JSON that every later recording choked on, and a kill between two renames
left fewer cases in `cases/` with the old ones hidden in the stage, which `verify` counted as a complete set. Write the
marker under a temporary name and rename it, keep the last rename inside the rollback, and make `caseFiles` and `packCases`
refuse a folder that holds a `.record-*/.commit`.
If `restore` itself fails, keep `.commit` in the `.record-*` stage so a later run can still finish recovery and readers refuse the partial folder instead of treating it as complete.
That holds for both callers of `restore`: a failed undo in `sweepStages` must say which earlier stage it was undoing and keep the stage, not surface a bare rename error.

**`pointerdown` is also the start of a drag.** The bricks page tapped Space on every press of the court, so dragging the paddle
during "ready... set..." launched the ball. Launch on `pointerup` when the pointer did not move since `pointerdown`, and let
a drag only move the paddle.

**A comment saying "like the original" is a claim to check against the original's condition.** Snake's page paused on hide only when the board was playing, while the original pauses for every board state but "not ready" once its visibility listener exists (it installs the listener only after the first direction key, so hiding the page after the welcome Play but before that key does not pause it), so a game hidden after "play again" ran at once on the page. Copy the original's condition, not a reading of it.

**`:=` cannot infer a type from an untyped object.** In a Godot smoke script, `var x := n % g.COLS` stopped the whole
script with a parse error because `g` (the scene's game) has no static type. Give the variable its type (`var x: int = ...`)
and run the script once with the Godot version CI uses before committing it.

**A full-window Control swallows clicks meant for `_unhandled_input`.** The Mines Godot scene's root `Control` kept the
default `mouse_filter` (stop), so with a display every click was taken as GUI input and the board never saw it. A headless
run did not show it, and a smoke test that calls `_unhandled_input` directly cannot. Set `mouse_filter = 2` on a root that
reads clicks in `_unhandled_input`, and send the smoke test's events with `root.push_input` under a display (`xvfb-run`).

**A script that needs an outside tool checks for it before the work, not at the end.** `scripts/compose.py` ran `ffmpeg` after drawing every frame, so a machine without it ended in a traceback with the GIF work already done, and a missing Pillow ended in a traceback at import. Check each tool up front (`shutil.which("ffmpeg")`, a guarded import) and exit 2 with one line that says what to install.

**Name the failed pass.** An invalid frame rate stops `ffmpeg` while making the palette. An unsupported output format fails later, while writing the GIF. Keep the tool's diagnostic on stderr and report the pass and exit code once so the useful error stays visible.

**A case name that matches nothing recorded nothing and exited 0.** The Snake and Rocks recorders kept the cases whose name was in the list, so a typo like `win-tinny` for `win-tiny` left no case: the summary said `"cases":0` and the run looked like it worked. Pick the cases with `pickCases` from `lib/stage.mjs`: an unknown name throws `no case "..." (cases: ...)` before anything is recorded, and the script prints that one line and exits 1.
Omit `only` to record all cases; an explicit empty list is also an error, not a successful run with zero recordings.

**A labels.json that skips a frame number lost every frame after the gap.** `scripts/compose.py` hands ffmpeg the `f%04d.png` sequence, and ffmpeg stops at the first missing number without an error, so `i` values 0, 1, 3 made a GIF of two frames and exit 0. The frame numbers must run 0 to N-1; compose.py names the lowest missing one and exits 2 before drawing anything.

**A containment check on the lexical path served a symlink out of the folder.** `serveDir` refused `../` paths but
`path.resolve` does not follow symlinks and `readFileSync` does, so a link inside the served folder pointing outside
it returned the outside file. Judge the `realpath` of the target against the real folder, and keep a symlink that
stays inside working.

**A lexical sandbox check let a symlink write outside the game folder and overwrite a case.** The build
sandbox judged `read_file` / `write_file` paths with `path.resolve` plus a prefix check, and the oracle
protection (`cases/`, `record.mjs`, `game.json`) compared the same lexical path. `path.resolve` does not
follow symlinks and the fs calls do, so `games/<game>/escape -> /outside` wrote outside the folder and
`games/<game>/alias -> games/<game>/cases` replaced a recorded case. Judge the real target (for a write
that does not exist yet, the real nearest ancestor plus the rest, rejecting dangling links)
against the real folders, oracle check included, and keep a link that stays inside working.

**A schema that only opens objects in a list never sees the values in a plain list.** `inspect` recorded the
length of every array and then walked only the objects inside it, so a 2048 `grid` reported `array(len) 4..4`
and the tile values, the one bound a port needs, were nowhere in the dossier. Walk every element at
`field[]`, plain values and nested lists included, so `grid[][]` carries the observed tile range.
