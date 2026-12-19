// Run with: npm test
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "../scripts/compose.py");
const python = spawnSync("python3", ["-c", "import PIL"]).status === 0;
const ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

test("compose.py leaves only this run's frames in out/", { skip: !python || !ffmpeg }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-"));
  try {
    fs.writeFileSync(path.join(dir, "gen.py"), [
      "import sys, json",
      "from PIL import Image",
      "d = sys.argv[1]",
      "for i in range(5):",
      "    for s in 'lr': Image.new('RGB', (40, 30), (i * 40, 0, 0)).save(f'{d}/{s}{i:04d}.png')",
    ].join("\n"));
    assert.equal(spawnSync("python3", [path.join(dir, "gen.py"), dir]).status, 0);
    const labels = (n) => fs.writeFileSync(path.join(dir, "labels.json"), JSON.stringify(Array.from({ length: n }, (_, i) => ({ i, same: true }))));
    const compose = () => spawnSync("python3", [script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8" });
    labels(5);
    let r = compose();
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.readdirSync(path.join(dir, "out")).length, 5);
    labels(2);
    r = compose();
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(path.join(dir, "out")).sort(), ["f0000.png", "f0001.png"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports which ffmpeg pass failed and keeps its diagnostic", { skip: !python || !ffmpeg }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-ffmpeg-"));
  try {
    const frame = "from PIL import Image\nfor s in 'lr': Image.new('RGB', (40, 30)).save(s + '0000.png')";
    assert.equal(spawnSync("python3", ["-c", frame], { cwd: dir }).status, 0);
    fs.writeFileSync(path.join(dir, "labels.json"), JSON.stringify([{ i: 0, same: true }]));
    // Bad frame rate fails the palette pass. An unknown output format fails only the second pass.
    for (const [fps, output, stage] of [["abc", "out.gif", "palette"], ["8", "out.invalid", "GIF"]]) {
      const r = spawnSync("python3", [script, dir, path.join(dir, output), "A", "B", "step"], {
        encoding: "utf8", env: { ...process.env, FPS: fps, WIDTH: "100" },
      });
      assert.equal(r.status, 1, r.stderr);
      assert.equal(r.stdout, "");
      assert.doesNotMatch(r.stderr, /Traceback/);
      const lines = r.stderr.trim().split(/\r?\n/);
      assert.ok(lines.length > 1, r.stderr);
      assert.equal(lines.filter(line => line.startsWith("compose.py:")).length, 1);
      assert.match(lines.at(-1), new RegExp("^compose\\.py: ffmpeg failed \\(exit -?\\d+\\) making the " + stage + "$"));
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports missing arguments before importing Pillow", { skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
  const result = spawnSync("python3", ["-S", script], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.equal(result.stderr.trim(), "usage: compose.py <frames dir> <out.gif> <left title> <right title> <unit>");
  assert.equal(result.stdout, "");
});

test("compose.py reports missing labels.json before importing Pillow", { skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-missing-"));
  try {
    const result = spawnSync("python3", ["-S", script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr.trim(), /^compose\.py: .*labels\.json not found \(a demo script writes it next to the l0000\.png and r0000\.png frames\)$/);
    assert.equal(result.stdout, "");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports missing ffmpeg before drawing any frame", { skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-noffmpeg-"));
  try {
    fs.writeFileSync(path.join(dir, "labels.json"), JSON.stringify([{ i: 0, same: true }]));
    const python3 = spawnSync("sh", ["-c", "command -v python3"], { encoding: "utf8" }).stdout.trim();
    const env = { ...process.env, PATH: dir };
    const result = spawnSync(python3, [script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8", env });
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stderr.trim(), "compose.py: ffmpeg not found on PATH (install it, e.g. from https://ffmpeg.org/download.html)");
    assert.equal(result.stdout, "");
    assert.equal(fs.existsSync(path.join(dir, "out")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports missing Pillow in one line, without a traceback",{ skip: spawnSync("python3", ["--version"]).status !== 0 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-nopillow-"));
  try {
    fs.writeFileSync(path.join(dir, "labels.json"), JSON.stringify([{ i: 0, same: true }]));
    // a stand-in ffmpeg, so the ffmpeg check passes and the Pillow import is reached; -S keeps site-packages (and Pillow) off the path
    const bin = path.join(dir, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "ffmpeg"), "#!/bin/sh\n");
    fs.chmodSync(path.join(bin, "ffmpeg"), 0o755);
    const python3 = spawnSync("sh", ["-c", "command -v python3"], { encoding: "utf8" }).stdout.trim();
    const env = { ...process.env, PATH: bin };
    const result = spawnSync(python3, ["-S", script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8", env });
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stderr.trim(), "compose.py: needs Pillow (pip install pillow)");
    assert.equal(result.stdout, "");
    assert.equal(fs.existsSync(path.join(dir, "out")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports empty labels.json before creating out/ or running ffmpeg", { skip: !python || !ffmpeg }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-empty-"));
  try {
    fs.writeFileSync(path.join(dir, "labels.json"), "[]");
    const result = spawnSync("python3", [script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8" });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr.trim(), /^compose\.py: .*labels\.json has no frames$/);
    assert.equal(result.stdout, "");
    assert.equal(fs.existsSync(path.join(dir, "out")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports a labels.json that is not valid JSON before creating out/ or running ffmpeg", { skip: !python || !ffmpeg }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-badjson-"));
  try {
    // what a demo script stopped while writing labels.json leaves behind
    fs.writeFileSync(path.join(dir, "labels.json"), '[{"i": 0, "same": true},');
    const result = spawnSync("python3", [script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8" });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr.trim(), /^compose\.py: .*labels\.json is not valid JSON: Expecting value: line \d+ column \d+ \(char \d+\)$/);
    assert.equal(result.stderr.includes("Traceback"), false);
    assert.equal(result.stdout, "");
    assert.equal(fs.existsSync(path.join(dir, "out")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports a labels.json whose entries are not frames in one line", { skip: !python || !ffmpeg }, () => {
  const cases = [
    ['{"a":1}', /is not a list of frames$/],
    ["[1]", /entry 0 is not a frame/],
    ['[{"x":1}]', /entry 0 is not a frame/],
    ['[{"i":"3","same":true}]', /entry 0 is not a frame/],
    ['[{"i":true,"same":true}]', /entry 0 is not a frame/],
    ['[{"i":0,"same":true},{"i":1}]', /entry 1 is not a frame/],
    ['[{"i":0,"same":true},{"i":0,"same":true}]', /entry 1 repeats frame 0$/],
    ['[{"i":0,"same":true},{"i":2,"same":true}]', /missing frame 1$/],
    ['[{"i":1,"same":true}]', /0 to 0 with no gaps, missing frame 0$/],
  ];
  for (const [json, expected] of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-shape-"));
    try {
      fs.writeFileSync(path.join(dir, "labels.json"), json);
      const result = spawnSync("python3", [script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8" });
      assert.equal(result.status, 2, `${json}: ${result.stderr}`);
      assert.match(result.stderr.trim(), expected, json);
      assert.equal(result.stderr.includes("Traceback"), false, json);
      assert.equal(fs.existsSync(path.join(dir, "out")), false, json);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("compose.py checks both sides of every frame before touching out/", { skip: !python || !ffmpeg }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-missing-frame-"));
  try {
    const png = spawnSync("python3", ["-c", "import sys; from PIL import Image; Image.new('RGB', (40, 30)).save(sys.stdout.buffer, 'PNG')"]);
    assert.equal(png.status, 0, png.stderr.toString());
    for (const side of ["l", "r"]) fs.writeFileSync(path.join(dir, side + "0000.png"), png.stdout);
    fs.writeFileSync(path.join(dir, "labels.json"), JSON.stringify([{ i: 0, same: true }, { i: 1, same: true }]));
    for (const side of ["l", "r"]) {
      const missing = path.join(dir, side + "0001.png");
      const result = spawnSync("python3", [script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8" });
      assert.equal(result.status, 2, result.stderr);
      assert.equal(result.stderr.trim(), `compose.py: ${missing} not found (labels.json names frame 1)`);
      assert.equal(result.stdout, "");
      const out = path.join(dir, "out");
      if (side === "l") {
        assert.equal(fs.existsSync(out), false);
        fs.mkdirSync(out);
        fs.writeFileSync(path.join(out, "f0000.png"), "previous run");
      } else {
        assert.equal(fs.readFileSync(path.join(out, "f0000.png"), "utf8"), "previous run");
      }
      fs.writeFileSync(missing, png.stdout);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compose.py reports a labels.json that is not valid UTF-8 in one line", { skip: !python || !ffmpeg }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rea-compose-badutf8-"));
  try {
    fs.writeFileSync(path.join(dir, "labels.json"), Buffer.from([0xff, 0xfe, 0x5b]));
    const result = spawnSync("python3", [script, dir, path.join(dir, "a.gif"), "A", "B", "step"], { encoding: "utf8" });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr.trim(), /^compose\.py: .*labels\.json is not valid JSON: .*codec can't decode byte/);
    assert.equal(result.stderr.includes("Traceback"), false);
    assert.equal(result.stderr.trim().includes("\n"), false);
    assert.equal(result.stdout, "");
    assert.equal(fs.existsSync(path.join(dir, "out")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
