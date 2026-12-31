# Studio Polish & Reasoning-Model Workflow

`rea-games` proves that a rebuild **behaves** identically to the original. Once `verify` is green, the playable
front end (`ports/web/index.html` → `docs/play/<game>.html`, plus Godot / Bevy / Unity scenes) is where clean-room
presentation turns a verified rules module into a game people actually want to play.

This guide captures the practical architecture and visual/audio lessons that hold up across both retro arcade ports
and modern mobile hybrid-casual puzzle games.

## 1. Separate Deterministic Rules from 60fps Juice

Never mix visual tween state into the verified rules module:

- **Rules module (`ports/web/<game>.mjs`):** Pure state transitions, zero DOM, zero `performance.now()`, injected
  `rng()`. Shared verbatim by `run.mjs` (for `verify`) and `index.html` (for play).
- **Presentation layer (`ports/web/index.html`):** Owns spring-physics interpolation (`x`/`y` toward target `tx`/`ty`),
  squash-and-stretch (`sx`/`sy`), hitstop frames (`0.03–0.05s`), micro screen-shake, particle bursts, floating score
  popups, and audio triggers.
- **Viewport sync:** Attach a `ResizeObserver` on the canvas container (not just `window.resize`) and recompute
  `dpr = Math.min(2, window.devicePixelRatio || 1)` plus entity screen coordinates whenever the frame resizes.
- **Zero DOM thrash during play:** Draw active gameplay entities on `<canvas>` instead of rebuilding DOM grids every
  move; reserve HTML/CSS for HUD headers, modals, and accessibility landmarks.

## 2. Clean-Room Visual Polish (No OS Emojis, Clean Alpha)

- **Avoid OS emojis in game UI:** Emoji glyphs render differently across macOS, Windows, iOS, and Android and read as
  prototyping placeholders. Use custom vector icons or clean-room 2D sprites.
- **9-slice UI chrome:** Use a single painted frame texture with CSS `border-image-slice: ... fill` for modals so
  borders stay crisp at any height without stretching corner details.
- **Sprite cutout hygiene:** When slicing sprites from a solid background:
  1. Flood-fill from all 4 outer edges to clear exterior background pixels.
  2. Check for **enclosed interior background holes** (handles, stems, padlocks, gears, letter counters) that outer
     flood-fill misses.
  3. Apply a subtle 1px matte defringe along transparent borders so dark backdrops never show a white halo.
- **Curved ribbon & 3D button alignment:** Glossy 3D buttons have a thicker bottom lip and arched ribbons curve upward
  in the center — compensate text vertical alignment (`padding-bottom` on buttons, negative top offset on arched
  ribbons) and match text stroke hues to the button/ribbon surface.

## 3. Zero-Dependency WebAudio SFX & Ambience

Single-file bundled playables (`docs/play/*.html`) should not depend on external MP3/WAV fetches:

- Synthesize tactile feedback with WebAudio oscillators + filtered noise bursts (wood thock, merge pop, combo pitch
  escalation, win arpeggio), unlocked lazily on the first pointer or keyboard event.
- Provide an explicit mute toggle (`aria-pressed`) in the HUD and respect user preference in `localStorage`.

## 4. Native Inspection & Bring-Your-Own-Model Build Loop

`rea-games` ships the reverse-engineering primitives directly in the CLI so any coding agent or developer gets them
without vendor lock-in:

- **`rea-games inspect <game> [--json]`:** Extracts a structured dossier from the recorded cases and `originals/<game>`
  (state schema with min/max bounds, input alphabet & `dt` range, RNG tape draws per case, and original `Math.random` /
  timer call sites).
- **`rea-games build <game>`:** Drives any OpenAI-compatible `/v1/chat/completions` endpoint you choose (local
  Ollama/vLLM or any cloud provider) through `inspect_game` → `write_file` → `run_verify`:

```bash
export OPENAI_API_KEY="..."           # or REA_API_KEY
export OPENAI_BASE_URL="http://..."   # or REA_BASE_URL
node bin/rea-games.mjs build <game> --port web --model <your-model> --max-tokens 16384 --mutate --trajectory logs/<game>.jsonl
```

Key operational practices built into `lib/build.mts`:

1. **Generous reasoning token budget (`--max-tokens 16384`):** Reasoning models that emit `reasoning_content` can hit
   `finish_reason: "length"` before emitting tool calls if `max_tokens` is capped at `4096`. `rea-games build` defaults
   to `16384` and automatically detects & nudges on a reasoning-token budget cliff.
2. **Isolate the verification oracle:** `lib/build.mts` blocks `write_file` from touching `record.mjs`, `game.json`,
   and `cases/*`. Any model can only pass by making the port match the recorded traces.
3. **Iterate on the exact first diff:** `run_verify()` returns the exact step index and field path (`trace[k].field: a != b`)
   so fixes target the root formula instead of guessing.
4. **Always run `--dry-run` first** in CI or new setups to validate game metadata, recorded cases, and endpoint
   resolution without spending tokens.
5. **Follow up with automated mutant checks:** Pass `--mutate` to `rea-games build` or run
   `node bin/rea-games.mjs mutate <game> --port web --count 5` after `verify` turns green to automatically break
   isolated constants/comparisons, confirm `verify` kills each mutant, and restore every file cleanly.
