# Unity 6 & 3D Engine Architecture Guide

`rea-games` treats **Unity** as a first-class verification target — without requiring the Unity Editor in CI. By
separating deterministic simulation rules from Unity's `MonoBehaviour` and 3D rendering pipeline, a single C# rules file
is both **frame-for-frame verified via `dotnet`** and **playable in Unity 6** across desktop, WebGL, iOS, and Android.

The reference implementation lives in [`games/2048/ports/unity/`](../games/2048/ports/unity/).

---

## 1. The Split Architecture (Verified Core + 2D/3D Unity View)

```
┌───────────────────────────────────────────────────────────────────┐
│  Assets/Scripts/<Game>Core.cs   (Pure C# 9, ZERO UnityEngine)     │
│  • All rules, constants, state transitions, fixed-step kinematics │
│  • Injected RNG delegate: Func<double> rng                        │
│  • Deterministic serialization of trace snapshots                 │
└──────────────┬────────────────────────────────────┬───────────────┘
               │ compiled directly by               │ compiled directly by
               ▼                                    ▼
┌──────────────────────────────┐     ┌──────────────────────────────┐
│ runner/Runner.csproj (.NET)  │     │ Unity 6 Scene (MonoBehaviour)│
│ • Reads case JSON on stdin   │     │ • 3D meshes / URP / lighting │
│ • Replays tape + inputs      │     │ • Camera rigs, VFX, shaders  │
│ • Prints {trace, tapeUsed}   │     │ • Touch/gamepad/keyboard     │
│ • Verified in CI in < 1s     │     │ • Audio, haptics, mobile UI  │
└──────────────────────────────┘     └──────────────────────────────┘
```

Because `runner/Runner.csproj` links the exact same `Assets/Scripts/<Game>Core.cs` file via
`<Compile Include="../Assets/Scripts/<Game>Core.cs" />`, there is **zero code duplication** between the verified
headless runner and the playable Unity build.

---

## 2. Building 3D & Modern Games on a Verified Core

`rea-games` verifies **behavior**, not pixels. That means a verified rules core can drive a full **3D Unity scene**
(or Godot 3D / Bevy 3D scene) with modern lighting, camera choreography, and shaders:

- **Own your simulation math in the core:** Keep positions, velocities, hitboxes, cooldowns, timers, and RNG draws in
  pure C# structs/classes inside `<Game>Core.cs` using explicit `double` / `int` math. Do **not** depend on PhysX
  (`Rigidbody`) or `UnityEngine.Random` for trace-compared state, because native physics engines vary across CPU
  architectures and Unity versions.
- **Interpolate 3D visuals in `Update()`:** Step the core at fixed `dt` intervals (or on discrete moves), then smoothly
  lerp 3D `Transform` positions, squash-and-stretch scales, camera trauma/shake, and shader uniforms in Unity's
  `MonoBehaviour.Update()` between simulation ticks.
- **Isolate cosmetic randomness:** Pass the recorded RNG tape (`Func<double>`) strictly to gameplay decisions (spawns,
  drops, AI choices). Drive visual-only effects (sparks, dust motes, ambient foliage sway, camera jitter) with a
  separate un-taped `System.Random` or `UnityEngine.Random` so cosmetics never desync the tape.
- **Invariant culture & C# 9 target:** Always set `<LangVersion>9.0</LangVersion>`,
  `<InvariantGlobalization>true</InvariantGlobalization>`, and `<TreatWarningsAsErrors>true</TreatWarningsAsErrors>` in
  `runner/Runner.csproj` so decimal formatting (`"."` vs `","`) and C# syntax stay 100% compatible with Unity 6 and
  cross-platform CI.

---

## 3. Recommended Unity Port Layout

```text
games/<game>/ports/unity/
├── Assets/
│   ├── Scenes/
│   │   └── Main.unity            # Zero-setup scene (Press Play and it works)
│   └── Scripts/
│       ├── <Game>Core.cs         # Pure C# 9 rules (shared with runner/)
│       └── <Game>View.cs         # MonoBehaviour: 3D/2D rendering, input, audio, HUD
├── Packages/manifest.json
├── ProjectSettings/
└── runner/
    ├── Runner.csproj             # Links ../Assets/Scripts/<Game>Core.cs
    └── Program.cs                # Reads case on stdin, writes {trace, tapeUsed} on stdout
```

Register the port in `games/<game>/game.json`:

```json
"unity": {
  "build": ["dotnet", "build", "ports/unity/runner/Runner.csproj", "-c", "Release", "--nologo", "-v", "q"],
  "cmd": ["dotnet", "run", "--project", "ports/unity/runner/Runner.csproj", "-c", "Release", "--no-build"]
}
```

---

## 4. Verification & Mutant Checks

1. **Exact behavioral verification (no Unity Editor required):**
   ```bash
   node bin/rea-games.mjs verify <game> --port unity
   ```
2. **Automated mutation testing (proves the oracle catches regressions):**
   ```bash
   node bin/rea-games.mjs mutate <game> --port unity --count 5
   ```
3. **Interactive Unity 6 playtest:** Open `games/<game>/ports/unity/` in Unity 6, press Play, and verify keyboard/touch
   controls, HUD overlays, win/lose transitions, and restart flow. Document exact editor version and platform coverage
   in [`docs/STATUS.md`](STATUS.md).
