"""Puts the original's frames next to the rebuild's and writes a GIF: compose.py <frames dir> <out.gif> <left title> <right title> <unit>"""
import json, sys, subprocess, os, glob, shutil
if len(sys.argv) < 6:
    print("usage: compose.py <frames dir> <out.gif> <left title> <right title> <unit>", file=sys.stderr)
    sys.exit(2)

d, out, lt, rt, unit = sys.argv[1:6]
labels_path = os.path.join(d, "labels.json")
if not os.path.isfile(labels_path):
    print(f"compose.py: {labels_path} not found (a demo script writes it next to the l0000.png and r0000.png frames)", file=sys.stderr)
    sys.exit(2)

if shutil.which("ffmpeg") is None:
    print("compose.py: ffmpeg not found on PATH (install it, e.g. from https://ffmpeg.org/download.html)", file=sys.stderr)
    sys.exit(2)

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    print("compose.py: needs Pillow (pip install pillow)", file=sys.stderr)
    sys.exit(2)

with open(labels_path, encoding="utf-8") as f:
    try:
        labels = json.load(f)
    except (json.JSONDecodeError, UnicodeDecodeError) as e:
        print(f"compose.py: {labels_path} is not valid JSON: {e}", file=sys.stderr)
        sys.exit(2)
if not labels:
    print(f"compose.py: {labels_path} has no frames", file=sys.stderr)
    sys.exit(2)
if not isinstance(labels, list):
    print(f"compose.py: {labels_path} is not a list of frames", file=sys.stderr)
    sys.exit(2)
seen = set()
for n, label in enumerate(labels):
    if not isinstance(label, dict) or type(label.get("i")) is not int or label["i"] < 0 or "same" not in label:
        print(f"compose.py: {labels_path} entry {n} is not a frame (needs an integer \"i\" of 0 or more and a \"same\")", file=sys.stderr)
        sys.exit(2)
    if label["i"] in seen:  # the second one would overwrite the first caption and ffmpeg's f%04d sequence would come up short
        print(f"compose.py: {labels_path} entry {n} repeats frame {label['i']}", file=sys.stderr)
        sys.exit(2)
    seen.add(label["i"])
missing = next((k for k in range(len(labels)) if k not in seen), None)
if missing is not None:  # ffmpeg stops reading the f%04d sequence at the first gap and drops every later frame
    print(f"compose.py: {labels_path} frame numbers must run 0 to {len(labels) - 1} with no gaps, missing frame {missing}", file=sys.stderr)
    sys.exit(2)
# Check the entire input before clearing frames from a previous run.
for label in labels:
    i = label["i"]
    for side in "lr":
        frame = os.path.join(d, f"{side}{i:04d}.png")
        if not os.path.isfile(frame):
            print(f"compose.py: {frame} not found (labels.json names frame {i})", file=sys.stderr)
            sys.exit(2)

def font(sz, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    # DejaVu where Linux keeps it, then where Windows keeps fonts installed for everyone or for one user, then Segoe UI
    # Symbol on Windows without DejaVu (without any of them the captions lose ✓ and ·)
    win = os.environ.get("WINDIR", "C:/Windows")
    for p in ["/usr/share/fonts/truetype/dejavu/" + name, os.path.join(win, "Fonts", name),
              os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "Windows", "Fonts", name),
              os.path.join(win, "Fonts", "seguisym.ttf")]:
        if os.path.exists(p): return ImageFont.truetype(p, sz)
    return ImageFont.load_default()
BG = (20, 22, 28)
os.makedirs(os.path.join(d, "out"), exist_ok=True)
for old in glob.glob(os.path.join(d, "out", "f*.png")): os.remove(old)
for L in labels:
    i = L["i"]
    l = Image.open(os.path.join(d, f"l{i:04d}.png")).convert("RGB")
    r = Image.open(os.path.join(d, f"r{i:04d}.png")).convert("RGB")
    W, H = l.width + r.width + 30, l.height + 110
    im = Image.new("RGB", (W, H), BG); dr = ImageDraw.Draw(im)
    dr.text((20, 14), lt, font=font(22, True), fill=(232, 234, 240))
    dr.text((l.width + 30 + 10, 14), rt, font=font(22, True), fill=(255, 122, 69))
    im.paste(l, (0, 50)); im.paste(r, (l.width + 30, 50))
    msg = f"{unit} {i}   " + ("identical ✓" if L["same"] else "DIFFERENT")
    dr.text((20, H - 48), msg, font=font(24, True), fill=(120, 220, 140) if L["same"] else (255, 90, 90))
    if L.get("extra"):  # optional second caption line, e.g. what was compared
        dr.text((20, H - 18), L["extra"], font=font(14), fill=(139, 147, 167))
    dr.text((W - 330, H - 44), "rea-games", font=font(18), fill=(139, 147, 167))
    im.save(os.path.join(d, "out", f"f{i:04d}.png"))
frames = os.path.join(d, "out", "f%04d.png")
pal = os.path.join(d, "pal.png")
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
fps = os.environ.get("FPS", "8")
W = os.environ.get("WIDTH", "900")
def run_ffmpeg(stage, *args):
    result = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", fps, "-i", frames, *args])
    if result.returncode:
        sys.exit(f"compose.py: ffmpeg failed (exit {result.returncode}) making the {stage}")

scale = f"scale={W}:trunc(ih*{W}/iw/2)*2:flags=lanczos"
run_ffmpeg("palette", "-vf", f"{scale},palettegen=max_colors=96", pal)
run_ffmpeg("GIF", "-i", pal, "-lavfi", f"{scale}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4", out)
print(os.path.getsize(out) // 1024, "KB")
