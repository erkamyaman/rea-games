<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" width="400" alt="rea-games">
  </picture>
</p>

<p align="center"><sub>Made in Türkiye 🇹🇷 by <a href="https://github.com/erkamyaman">erKam Yaman</a> · <a href="https://github.com/sponsors/erkamyaman">❤️ Sponsor me</a> · <a href="#sponsors">Sponsors</a> · <a href="LICENSE">MIT</a><br>Sponsored by <a href="https://coderabbit.link/er-kam"><img src="docs/assets/brands/coderabbit.png" width="22" height="22" align="absmiddle" alt=""> <b>CodeRabbit</b></a></sub></p>

<p align="center">Also by me: <a href="https://github.com/erkamyaman/rust-anything"><b>rust-anything</b></a>, rewrite your app in Rust and prove it still behaves the same.<br>And <a href="https://github.com/erkamyaman/blood-native"><b>Blood Native</b></a>, write iOS and Android apps in the Blood language.</p>

<p align="center">
  <img src="docs/assets/2048.gif" alt="The original 2048 and the rebuild side by side, same moves, boards identical in every frame" width="820">
  <br><sub>The original 2048 (left) and a rebuild (right), same moves, same random numbers: the boards match on every move.</sub>
</p>

<p align="center">
  <img src="docs/assets/dino.gif" alt="The original Chrome Dino and the rebuild side by side, same inputs, identical state every frame" width="820">
  <br><sub>Chrome's Dino: 1,800 steps, 23 obstacles, a pterodactyl, then a crash. Obstacle positions, dino height, crash and score match on every step.</sub>
</p>

<p align="center">
  <img src="docs/assets/canvas-bird.gif" alt="The original Canvas Bird and the rebuild side by side; every draw call of every frame is identical" width="760">
  <br><sub>Canvas Bird: the original's state is private, so its draw calls are compared instead: all 1,140 steps match.</sub>
</p>

<p align="center">
  <img src="docs/assets/blocks.gif" alt="The original Blocks and the rebuild side by side, identical state every frame" width="760">
  <br><sub>Blocks: 36 runs against the original, 104,208 frames in total. The grid, the current and next pieces, the score and the row count match on every frame.</sub>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-555" alt="MIT license">
  <img src="https://img.shields.io/badge/games-10-2563EB" alt="10 games">
  <img src="https://img.shields.io/badge/recorded%20inputs-850%2C252-E2862A" alt="850,252 recorded inputs">
  <img src="https://img.shields.io/badge/runs%20in-Claude%20Code%20·%20Codex-6E40C9" alt="Runs in Claude Code and Codex">
</p>

Part of a family: [rea](https://github.com/morluto/rea) takes software apart, [rea-video](https://github.com/JuneYaooo/rea-video)
does it for video, [craft-anything](https://github.com/storytold/craft-anything) rebuilds apps, and
[rust-anything](https://github.com/erkamyaman/rust-anything) proves a Rust rewrite behaves like the original.
**rea-games does it for games.**

> [!IMPORTANT]
> **No crypto token.** This project has no coin or token, and never will. Any token using its name or mine (for example on pump.fun) is not mine: I did not create it, I don't endorse it, and I take no money from it. Don't buy it.

## Play the rebuilds

In your browser, no install: **[erkamyaman.github.io/rea-games](https://erkamyaman.github.io/rea-games/)**

Each rebuild is written clean-room from a behavior spec (`GAME.md`), passes its frame-by-frame recording, and owns its
own presentation — whether a 2D HTML5 canvas, a **Unity 6** project, **Godot 4**, or **Rust (Bevy)**. Because
`rea-games` verifies the deterministic rules core separately from rendering, the exact same verified logic can drive
retro 2D visuals or full **3D scenes** (3D meshes, URP lighting, shaders, camera rigs, and mobile touch UI).

| Game | Original | Play | Verified |
|---|---|---|---|
| 2048 | [gabrielecirulli/2048](https://github.com/gabrielecirulli/2048), MIT | [play it](https://erkamyaman.github.io/rea-games/play/2048.html) | 19 cases, 24,044 inputs: web, Godot, Rust (Bevy) and Unity ports |
| Dino | Chrome's offline dinosaur ([copy](https://github.com/wayou/t-rex-runner), BSD-3) | [play it](https://erkamyaman.github.io/rea-games/play/dino.html) | 29 cases, 63,000 inputs: web, Godot and Rust (Bevy) ports |
| Canvas Bird | [giotiskl/Canvas-Bird](https://github.com/giotiskl/Canvas-Bird), MIT | [play it](https://erkamyaman.github.io/rea-games/play/canvas-bird.html) | 30 cases, 68,409 inputs: web, Godot and Rust (Bevy) ports |
| Blocks (falling blocks) | [jakesgordon/javascript-tetris](https://github.com/jakesgordon/javascript-tetris), MIT | [play it](https://erkamyaman.github.io/rea-games/play/blocks.html) | 36 cases, 104,208 inputs: web, Godot and Rust (Bevy) ports |
| Bricks (brick breaking) | [jakesgordon/javascript-breakout](https://github.com/jakesgordon/javascript-breakout), MIT | [play it](https://erkamyaman.github.io/rea-games/play/bricks.html) | 37 cases, 209,600 inputs: web port |
| Paddles (two-paddle ball game) | [jakesgordon/javascript-pong](https://github.com/jakesgordon/javascript-pong), MIT | [play it](https://erkamyaman.github.io/rea-games/play/paddles.html) | 19 cases, 198,300 inputs: web port |
| Mines (mine-finding grid) | [Joeynoh/HTML5-Minesweeper](https://github.com/Joeynoh/HTML5-Minesweeper), MIT | [play it](https://erkamyaman.github.io/rea-games/play/mines.html) | 14 cases, 628 inputs: web and Godot ports |
| Cruel Mines (mines decided as you play) | [pwmarcz/kaboom](https://github.com/pwmarcz/kaboom), MIT | [play it](https://erkamyaman.github.io/rea-games/play/cruel-mines.html) | 14 cases, 3,163 inputs: web port; the SAT solver's layout choice comes from the recording ([why](games/cruel-mines/GAME.md#which-layout-the-solver-returns)) |
| Snake | [patorjk/JavaScript-Snake](https://github.com/patorjk/JavaScript-Snake), MIT | [play it](https://erkamyaman.github.io/rea-games/play/snake.html) | 21 cases, 134,800 inputs: web port |
| Rocks (space rocks) | [dmcinnes/HTML5-Asteroids](https://github.com/dmcinnes/HTML5-Asteroids), MIT | [play it](https://erkamyaman.github.io/rea-games/play/rocks.html) | 12 cases, 44,100 inputs: web port |

## How it works

```
original game ──(fake clock, seeded random numbers)──> cases/*.json   inputs + every random number + state after each step
                                                                          │
GAME.md  (what the recording shows)  ──> your port, in any engine  ──> rea-games verify  ──> identical, or the first difference
```

1. **Record.** The original runs unmodified. Its clock and `Math.random` are replaced from outside, so a run can be repeated. Every random number it draws is saved (the *tape*), with the inputs and the game state after each step.
2. **Spec.** `GAME.md` states the rules, the order of operations in a frame, the constants, the quirks (including the original's bugs) and what is not modelled.
3. **Port.** Any program that reads a case without `trace` on stdin and prints `{trace, tapeUsed}` is a port: JavaScript, Rust, Godot run headless, C#.
4. **Verify.** Every recorded state must match exactly, and the port must use exactly the recorded random numbers. The first difference is printed with its path.

What `verify all` prints at the end, from the CI run on `main` (Godot 4.4.1, cargo and the .NET SDK installed); the per-case `ok` lines above it are left out:

```
$ node bin/rea-games.mjs verify all
...
summary
  2048 / web           => 19/19 cases identical, 24044 inputs, 24063 recorded states
  2048 / godot         => 19/19 cases identical, 24044 inputs, 24063 recorded states
  2048 / bevy          => 19/19 cases identical, 24044 inputs, 24063 recorded states
  2048 / unity         => 19/19 cases identical, 24044 inputs, 24063 recorded states
  blocks / web         => 36/36 cases identical, 104208 inputs, 104244 recorded states
  blocks / godot       => 36/36 cases identical, 104208 inputs, 104244 recorded states
  blocks / bevy        => 36/36 cases identical, 104208 inputs, 104244 recorded states
  bricks / web         => 37/37 cases identical, 209600 inputs, 209637 recorded states
  canvas-bird / web    => 30/30 cases identical, 68409 inputs, 68439 recorded states
  canvas-bird / godot  => 30/30 cases identical, 68409 inputs, 68439 recorded states
  canvas-bird / bevy   => 30/30 cases identical, 68409 inputs, 68439 recorded states
  cruel-mines / web    => 14/14 cases identical, 3163 inputs, 3177 recorded states
  dino / web           => 29/29 cases identical, 63000 inputs, 63029 recorded states
  dino / godot         => 29/29 cases identical, 63000 inputs, 63029 recorded states
  dino / bevy          => 29/29 cases identical, 63000 inputs, 63029 recorded states
  mines / web          => 14/14 cases identical, 628 inputs, 642 recorded states
  mines / godot        => 14/14 cases identical, 628 inputs, 642 recorded states
  paddles / web        => 19/19 cases identical, 198300 inputs, 198319 recorded states
  rocks / web          => 12/12 cases identical, 44100 inputs, 44112 recorded states
  snake / web          => 21/21 cases identical, 134800 inputs, 134821 recorded states
```

A check that cannot fail proves nothing, so each port was also broken on purpose (a constant, a collision offset, a timing gate, a spawn-gap factor): `verify` failed each time, for example 5 of 30 Canvas Bird cases pass with the 30 fps gate changed, 3 of 19 for 2048 with the spawn odds changed from 0.9 to 0.8.

## Use it with an agent

```
claude plugin marketplace add erkamyaman/rea-games
claude plugin install rea-games@rea-games
```

The same plugin is listed in `.agents/plugins/marketplace.json` for agents that use that marketplace format (for example Codex: `codex plugin marketplace add erkamyaman/rea-games`, then `codex plugin add rea-games@rea-games`).

Then: *"rea this game: <link to an open-source game>, rebuild it in Godot."* The skill (`skills/rea-games/SKILL.md`) runs the loop above. It records, writes the spec, builds the port, verifies, and reports what it could not cover.

From a checkout, run `npm ci` once to compile the TypeScript CLI and libraries. Published npm packages already contain the JavaScript output.

Or by hand:

```
node bin/rea-games.mjs list
node bin/rea-games.mjs new my-game        # scaffold games/my-game
node bin/rea-games.mjs record my-game     # run the original, write the cases
node bin/rea-games.mjs inspect my-game    # print state schema, field bounds, RNG profile & source hotspots
node bin/rea-games.mjs build my-game --port web --model <id> --base-url <url> --mutate  # optional: bring your own OpenAI-compatible model
node bin/rea-games.mjs verify my-game --port web
node bin/rea-games.mjs mutate my-game --port web                     # break constants/operators on purpose and prove verify fails each time
node bin/rea-games.mjs pack all           # gzip the cases for git
```

Needs Node 22. Browser games also need Playwright with Chromium (`npm install --no-save playwright && npx playwright install chromium`); for a Playwright install outside the repository, point `PLAYWRIGHT_PATH` at its `playwright` folder (`export PLAYWRIGHT_PATH=/usr/local/lib/node_modules/playwright` before the record command). The Rust ports need `cargo`, the Godot one a Godot 4.4 binary (`REA_GODOT=/path/to/godot`), the Unity one the .NET 11 SDK (`dotnet`; the Unity editor is only needed to play the scene).

## Engines

| Target | Status |
|---|---|
| Web (canvas, one HTML file, mobile friendly) | every game (2048, Dino, Canvas Bird, Blocks, Bricks, Paddles, Mines, Cruel Mines, Snake, Rocks), verified |
| Rust / Bevy | 2048, Dino, Canvas Bird and Blocks as Bevy projects (`dino-core` logic verified through `dino-runner`; the Bevy windows were played on Windows only: see `docs/STATUS.md`) |
| Godot 4.4 (GDScript) | 2048, Dino, Canvas Bird, Blocks and Mines, verified: a headless runner passes every case. Each playable scene (`ports/godot/main.tscn`) loads and takes input in a headless smoke test. The first four were played on Windows with Godot 4.7.2, not on 4.4; the Mines scene was run with Godot 4.4.1 on Linux, driven by a script rather than played by hand (details in `docs/STATUS.md`) |
| Unity (C#) | 2048, verified: a headless `dotnet` runner compiles the Unity 6 scene's own pure-C# rules file (`Assets/Scripts/Game2048.cs`, zero `UnityEngine` imports) and passes every case without the editor. The Unity 6 scene (`ports/unity`) was built for Windows and played with the keyboard; the win and game-over overlays were not seen on screen. See [`docs/unity.md`](docs/unity.md) for the Unity 6 & 3D architecture guide |
| Capacitor (wrap the web build for iOS/Android) | `apps/capacitor`: 2048, Dino, Canvas Bird and Blocks in an Android app (the pages from `docs/play/`, copied unchanged), played with touch on one Android 15 emulator (Pixel 8 Pro, built on Windows). No iOS project yet, and no real device was tried |

A port counts as verified only when `verify` runs it through its runner. Ports that are not verified are labelled as such.

## Unity 6 & 3D Engines

`rea-games` is designed so **Unity 6**, **Godot 4 (2D/3D)**, and **Bevy (2D/3D)** ports stay provably identical to the
original without sacrificing modern visuals:

- **One shared deterministic core:** Keep all rules, fixed-step kinematics, collision math, and RNG draws in a pure
  engine-free module (`Assets/Scripts/<Game>Core.cs` in C# 9 for Unity, `*-core` crate for Bevy, pure GDScript for
  Godot). Headless runners verify every recorded frame in CI in under a second — no Unity Editor required.
- **Upgrade visuals freely to 3D or studio 2D:** Layer 3D meshes, URP shaders, camera rigs, spring interpolation,
  particles, spatial audio, and mobile touch controls in the engine view (`MonoBehaviour` / Bevy systems / Godot scenes)
  on top of the verified core, using a separate cosmetic RNG stream so visual juice never desyncs the gameplay tape.
- **Guides:** [`docs/unity.md`](docs/unity.md) (Unity 6 & 3D architecture, `.csproj` setup, mobile/iOS/Android notes) ·
  [`docs/studio-polish.md`](docs/studio-polish.md) (60fps canvas juice, WebAudio synthesis, sprite alpha hygiene, and
  native `inspect` / `mutate` / `build` workflow).

## Legal, in short

Rebuilding behavior from a recording is clean-room work. Originals are included only where their licence allows it, unmodified, with their licence (`NOTICE`). Rebuilds use no art, sound, names or code from the originals. If you add a game, check its licence first and do not use a trademarked name.

## What it does not do (yet)

- It matches **behavior**, not looks: the rebuilds draw their own art.
- Games must be runnable and deterministic once their clock and random numbers are controlled. Network games, and games whose state cannot be observed from outside, need more work.
- Coverage is what the cases hit. Each `GAME.md` lists the gaps (for Dino: few crashes into the flying obstacle; for Canvas Bird: few hits on the bottom pipe).

Details: [`docs/STATUS.md`](docs/STATUS.md) · [`docs/unity.md`](docs/unity.md) · [`docs/studio-polish.md`](docs/studio-polish.md) · [`DECISIONS.md`](DECISIONS.md) · [`docs/pitfalls.md`](docs/pitfalls.md) · [`NOTICE`](NOTICE)

## Sponsors

<p align="center">
  <a href="https://github.com/erkamyaman/rea-games">rea-games</a> is free and open source. If it helps your work, please consider sponsoring it.<br>
  Your support keeps new games and engine ports coming.
</p>

<p align="center"><sub>Your safety comes first: sponsors get a logo and a link here, nothing more. No paid recommendations and no setup guides for third-party AI API resellers, so nothing here steers your code, keys or data somewhere you didn't choose.</sub></p>

<p align="center">
  <a href="https://coderabbit.link/er-kam">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/company-dark.svg">
      <img src="docs/assets/sponsors/company-light.svg" width="800" alt="Company sponsor: CodeRabbit">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/sponsors/erkamyaman">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/sponsors/sponsors-dark.svg">
      <img src="docs/assets/sponsors/sponsors-light.svg" width="800" alt="Sponsors: Santosh Yadav, Hakan Soytürk, Ali Yilmaz, Ashley Hunter, Fatih Uzuntaş, bugrcvi, starwish.ing, omerrgoren, Azazel">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/sponsors/erkamyaman"><img src="https://img.shields.io/badge/Become_a_sponsor-%E2%9D%A4-db61a2?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Become a sponsor"></a>
  <a href="https://buymeacoffee.com/erkamyaman"><img src="https://img.shields.io/badge/Buy_me_a_coffee-%E2%98%95-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>
</p>

MIT licensed. Made in Türkiye 🇹🇷 by [erKam Yaman](https://github.com/erkamyaman).
