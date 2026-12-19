#!/usr/bin/env python3
"""Renders docs/capture.png and docs/demo.gif from the real output of leafhop.

No screen recorder is involved. The script:
  1. copies bin/, src/, package.json and examples/ into a temporary folder,
  2. runs the real tool there with FORCE_COLOR=1 and captures stdout,
  3. parses the ANSI colors and draws every character on a dark terminal canvas
     with Pillow.

The text on the images is the captured bytes, nothing is retyped. Only the
typing animation in the GIF is simulated: the command line is revealed a few
characters at a time before its real output appears.

Usage (from the repository root):
    python3 scripts/render.py

Needs Node 18+ and Pillow (pip install pillow). Font: DejaVu Sans Mono, path
overridable with LEAFHOP_FONT and LEAFHOP_FONT_BOLD.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
FONT = os.environ.get("LEAFHOP_FONT", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf")
FONT_BOLD = os.environ.get("LEAFHOP_FONT_BOLD", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf")
SIZE = 16
LINE_H = 24
PAD_X = 22
PAD_TOP = 52
PAD_BOTTOM = 20

BG = (24, 26, 33)
BAR = (36, 39, 48)
FG = (214, 217, 224)
COLORS = {
    None: FG,
    31: (255, 117, 117),
    32: (126, 224, 143),
    33: (244, 204, 108),
    36: (115, 205, 235),
}
DIM_MIX = 0.55

COMMANDS = [
    ["examples/"],
    ["examples/", "--fix"],
    ["examples/"],
]

ANSI = re.compile(r"\x1b\[([0-9;]*)m")


def run_tool(workdir, args):
    env = {k: v for k, v in os.environ.items() if k not in ("NO_COLOR", "FORCE_COLOR")}
    env["FORCE_COLOR"] = "1"
    proc = subprocess.run(
        ["node", "bin/leafhop.js", *args], cwd=workdir, env=env, capture_output=True, text=True, check=False
    )
    if proc.stderr:
        sys.exit(f"leafhop wrote to stderr: {proc.stderr[:200]}")
    return proc.stdout


def parse(text):
    """ANSI text -> list of lines, each a list of (char, (color, bold, dim))."""
    lines, cur = [], []
    color, bold, dim = None, False, False
    pos = 0
    for m in ANSI.finditer(text):
        for ch in text[pos:m.start()]:
            if ch == "\n":
                lines.append(cur)
                cur = []
            else:
                cur.append((ch, (color, bold, dim)))
        pos = m.end()
        for code in (m.group(1) or "0").split(";"):
            n = int(code or 0)
            if n == 0:
                color, bold, dim = None, False, False
            elif n == 1:
                bold = True
            elif n == 2:
                dim = True
            elif n in COLORS:
                color = n
    for ch in text[pos:]:
        if ch == "\n":
            lines.append(cur)
            cur = []
        else:
            cur.append((ch, (color, bold, dim)))
    if cur:
        lines.append(cur)
    return lines


def prompt_line(command):
    line = [("$", (32, True, False)), (" ", (None, False, False))]
    line += [(c, (None, False, False)) for c in command]
    return line


class Canvas:
    def __init__(self, cols, rows):
        self.font = ImageFont.truetype(FONT, SIZE)
        self.bold = ImageFont.truetype(FONT_BOLD, SIZE)
        self.cw = self.font.getlength("M")
        self.cols, self.rows = cols, rows
        self.w = int(round(PAD_X * 2 + self.cw * cols))
        self.h = PAD_TOP + LINE_H * rows + PAD_BOTTOM

    def draw(self, lines, cursor=None):
        img = Image.new("RGB", (self.w, self.h), BG)
        d = ImageDraw.Draw(img)
        d.rectangle([0, 0, self.w, 34], fill=BAR)
        for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
            d.ellipse([18 + i * 24, 11, 32 + i * 24, 25], fill=c)
        d.text((self.w / 2, 17), "leafhop", font=self.font, fill=(150, 154, 166), anchor="mm")
        for r, line in enumerate(lines[-self.rows:]):
            y = PAD_TOP + r * LINE_H
            for c, (ch, (color, bold, dim)) in enumerate(line):
                if ch == " ":
                    continue
                fill = COLORS[color]
                if dim:
                    fill = tuple(int(fill[i] * DIM_MIX + BG[i] * (1 - DIM_MIX)) for i in range(3))
                d.text((PAD_X + c * self.cw, y), ch, font=self.bold if bold else self.font, fill=fill)
        if cursor is not None:
            r, c = cursor
            x, y = PAD_X + c * self.cw, PAD_TOP + r * LINE_H
            d.rectangle([x, y + 2, x + self.cw - 1, y + LINE_H - 4], fill=(200, 204, 214))
        return img


def main():
    DOCS.mkdir(exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="leafhop-render-"))
    try:
        for name in ("bin", "src", "examples"):
            shutil.copytree(ROOT / name, work / name)
        shutil.copy(ROOT / "package.json", work / "package.json")
        steps = []
        for args in COMMANDS:
            cmd = "node bin/leafhop.js " + " ".join(args)
            steps.append((cmd, parse(run_tool(work, args))))
    finally:
        shutil.rmtree(work, ignore_errors=True)

    widest = max(len(l) for _, out in steps for l in out)
    cols = max(widest, max(len(c) + 2 for c, _ in steps)) + 1

    # capture.png: first command with its complete report
    cmd, out = steps[0]
    lines = [prompt_line(cmd)] + out
    canvas = Canvas(cols, len(lines) + 1)
    canvas.draw(lines).save(DOCS / "capture.png", optimize=True)
    print(f"docs/capture.png {canvas.w}x{canvas.h}")

    # demo.gif
    rows = 34
    g = Canvas(cols, rows)
    palette_src = canvas.draw(lines).quantize(colors=160, method=Image.Quantize.MEDIANCUT)
    frames, durations = [], []

    def snap(lines_now, ms, cursor=None):
        shown = lines_now[-rows:]
        cur = None
        if cursor is not None:
            cur = (min(cursor[0], len(shown) - 1), cursor[1])
            if len(lines_now) > rows:
                cur = (len(shown) - 1, cursor[1])
        img = g.draw(lines_now, cur).quantize(palette=palette_src, dither=Image.Dither.NONE)
        frames.append(img)
        durations.append(ms)

    for i, (cmd, out) in enumerate(steps):
        screen = []
        full = prompt_line(cmd)
        screen.append(full[:2])
        snap(screen, 700 if i == 0 else 350, (0, 2))
        for n in range(3, len(full) + 1, 3):
            screen[0] = full[:n]
            snap(screen, 60, (0, n))
        screen[0] = full
        snap(screen, 450, (0, len(full)))
        shown = 0
        step = 6 if len(out) > 20 else 3
        while shown < len(out):
            shown = min(len(out), shown + step)
            snap([full] + out[:shown], 110)
        hold = [4200, 1800, 4500][i]
        snap([full] + out, hold)

    frames[0].save(
        DOCS / "demo.gif", save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True, disposal=1
    )
    total = sum(durations) / 1000
    size = (DOCS / "demo.gif").stat().st_size
    print(f"docs/demo.gif {g.w}x{g.h}, {len(frames)} frames, {total:.1f}s, {size / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
