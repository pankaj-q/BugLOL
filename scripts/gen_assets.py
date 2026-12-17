#!/usr/bin/env python3
"""Generate buglol's cat GIF assets from scripts/sources/.

Pipeline per asset:
  1. load source frame(s) (jpg or animated gif)
  2. cut out the subject with macOS Vision (scripts/remove_bg.swift) -> RGBA
  3. crop to the subject, downscale to a small size, add subtle motion
  4. quantize to a compact palette with a transparent background index
  5. save animated GIF (loop forever) + preview contact sheet

Outputs: assets/success.gif, assets/error.gif, assets/port.gif, docs/preview.png
Requires: Python 3 + Pillow, macOS + swiftc (asset generation only, dev-time).
Usage:    python3 scripts/gen_assets.py
"""

from __future__ import annotations

import math
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageSequence

ROOT = Path(__file__).resolve().parent.parent
SOURCES = ROOT / "scripts" / "sources"
ASSETS = ROOT / "assets"
SWIFT_HELPER = ROOT / "scripts" / "remove_bg.swift"

MAX_SIDE = 96          # px, longest side of the final GIF
COLORS = 63            # palette colors (index 255 reserved for transparent)
ALPHA_THRESHOLD = 128
TRANSPARENT_INDEX = 255
PAD = 3                # px padding so motion never clips

# Subtle motion for the two still images: (dx per frame, dy per frame, duration_ms).
MOTIONS = {
    "error": ([0, -3, 3, -2, 2, -1, 1, 0, 0, 0, 0, 0], [0] * 12, 85),
    "port": ([0] * 8, [0, -1, -2, -1, 0, 1, 2, 1], 120),
}

STATIC_SOURCES = {"error": "error.jpg", "port": "port.jpg"}
ANIMATED_SOURCES = {"success": "success.gif"}

PREVIEW_FRAMES = {  # indexes into the final frame list (clamped in code)
    "success": (0, 14, 25),
    "error": (0, 2, 6),
    "port": (0, 2, 6),
}

FONT_PATH = "/System/Library/Fonts/Menlo.ttc"


# ---------------------------------------------------------------- helpers

def font(size: int, bold: bool = False):
    try:
        return ImageFont.truetype(FONT_PATH, size, index=1 if bold else 0)
    except OSError:
        return ImageFont.load_default()


def build_helper(tmp: Path) -> Path:
    exe = tmp / "remove_bg"
    subprocess.run(["swiftc", "-O", str(SWIFT_HELPER), "-o", str(exe)], check=True)
    return exe


def cutout(helper: Path, src_png: Path, out_png: Path) -> Image.Image:
    subprocess.run([str(helper), str(src_png), str(out_png)], check=True)
    return Image.open(out_png).convert("RGBA")


def load_source_frames(path: Path) -> tuple[list[Image.Image], list[int]]:
    im = Image.open(path)
    if getattr(im, "is_animated", False):
        frames = [fr.convert("RGB") for fr in ImageSequence.Iterator(im)]
        durations = []
        for i in range(im.n_frames):
            im.seek(i)
            durations.append(int(im.info.get("duration", 100)))
        return frames, durations
    return [im.convert("RGB")], [100]


def union_bbox(images: list[Image.Image]) -> tuple[int, int, int, int]:
    boxes = [im.getchannel("A").getbbox() for im in images]
    boxes = [b for b in boxes if b]
    return (
        min(b[0] for b in boxes),
        min(b[1] for b in boxes),
        max(b[2] for b in boxes),
        max(b[3] for b in boxes),
    )


def fit_size(w: int, h: int) -> tuple[int, int]:
    scale = min(MAX_SIDE / max(w, h), 1.0)
    return max(1, round(w * scale)), max(1, round(h * scale))


def place_on_canvas(img: Image.Image, canvas_size, dx: int, dy: int) -> Image.Image:
    cw, ch = canvas_size
    canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    ox = (cw - img.width) // 2 + dx
    oy = (ch - img.height) // 2 + dy
    canvas.paste(img, (ox, oy))
    return canvas


def quantize_frame(rgba: Image.Image) -> Image.Image:
    """Convert RGBA to a P-mode frame with index 255 as the transparent key."""
    rgb = rgba.convert("RGB")
    alpha = rgba.getchannel("A").point(lambda a: 255 if a >= ALPHA_THRESHOLD else 0)
    q = rgb.quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pix = q.load()
    mask = alpha.load()
    for y in range(q.height):
        for x in range(q.width):
            if mask[x, y] == 0:
                pix[x, y] = TRANSPARENT_INDEX
    palette = (q.getpalette() or [])[: COLORS * 3]
    palette += [0] * (768 - len(palette))
    q.putpalette(palette)
    return q


def save_gif(frames: list[Image.Image], durations: list[int], out_path: Path) -> None:
    paletted = [quantize_frame(f) for f in frames]
    paletted[0].save(
        out_path,
        save_all=True,
        append_images=paletted[1:],
        duration=durations,
        loop=0,
        transparency=TRANSPARENT_INDEX,
        disposal=2,
        optimize=False,
    )


# ---------------------------------------------------------------- per asset

def build_animated(name: str, helper: Path, work: Path) -> tuple[list[Image.Image], list[int]]:
    src_frames, durations = load_source_frames(SOURCES / ANIMATED_SOURCES[name])
    cuts: list[Image.Image] = []
    for i, fr in enumerate(src_frames):
        src_png = work / f"{name}_src_{i:02d}.png"
        out_png = work / f"{name}_cut_{i:02d}.png"
        fr.save(src_png)
        cuts.append(cutout(helper, src_png, out_png))
    box = union_bbox(cuts)
    crops = [c.crop(box) for c in cuts]
    size = fit_size(box[2] - box[0], box[3] - box[1])
    resized = [c.resize(size, Image.Resampling.LANCZOS) for c in crops]
    canvas_size = (size[0] + PAD * 2, size[1] + PAD * 2)
    frames = [place_on_canvas(r, canvas_size, 0, 0) for r in resized]
    return frames, durations


def build_still(name: str, helper: Path, work: Path) -> tuple[list[Image.Image], list[int]]:
    src_png = work / f"{name}_src.png"
    Image.open(SOURCES / STATIC_SOURCES[name]).convert("RGB").save(src_png)
    cut = cutout(helper, src_png, work / f"{name}_cut.png")
    box = cut.getchannel("A").getbbox()
    crop = cut.crop(box)
    size = fit_size(crop.width, crop.height)
    still = crop.resize(size, Image.Resampling.LANCZOS)
    dx, dy, duration = MOTIONS[name]
    canvas_size = (size[0] + PAD * 2, size[1] + PAD * 2)
    frames = [place_on_canvas(still, canvas_size, dx[i], dy[i]) for i in range(len(dx))]
    return frames, [duration] * len(frames)


# ---------------------------------------------------------------- preview

def checkerboard(size: tuple[int, int], cell: int = 10) -> Image.Image:
    bg = Image.new("RGB", size, "#0d1117")
    d = ImageDraw.Draw(bg)
    for y in range(0, size[1], cell):
        for x in range(0, size[0], cell):
            if (x // cell + y // cell) % 2 == 0:
                d.rectangle((x, y, x + cell - 1, y + cell - 1), fill="#161b22")
    return bg


def make_preview(frames_by_name: dict[str, list[Image.Image]], out_path: Path) -> None:
    cell_w, cell_h, label_h = 180, 170, 22
    cols = 3
    sheet = checkerboard((cell_w * cols, (cell_h + label_h) * len(frames_by_name)))
    d = ImageDraw.Draw(sheet)
    f_label = font(11, True)
    for row, (name, frames) in enumerate(frames_by_name.items()):
        top = row * (cell_h + label_h)
        picks = [min(i, len(frames) - 1) for i in PREVIEW_FRAMES[name]]
        d.text((8, top + label_h // 2),
               f"assets/{name}.gif  ·  {frames[0].width}×{frames[0].height}  ·  {len(frames)} frames  ·  frames {picks}",
               font=f_label, fill="#c9d1d9", anchor="lm")
        for col, idx in enumerate(picks):
            fr = frames[idx]
            cell_bg = checkerboard((cell_w, cell_h))
            ox = (cell_w - fr.width) // 2
            oy = (cell_h - fr.height) // 2
            cell_bg.paste(fr, (ox, oy), fr)
            sheet.paste(cell_bg, (col * cell_w, top + label_h))
    sheet.save(out_path, optimize=True)


# ---------------------------------------------------------------- pipeline

def main() -> None:
    ASSETS.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="buglol_assets_") as tmp:
        work = Path(tmp)
        helper = build_helper(work)
        frames_by_name: dict[str, list[Image.Image]] = {}
        total = 0
        for name in ("success", "error", "port"):
            if name in ANIMATED_SOURCES:
                frames, durations = build_animated(name, helper, work)
            else:
                frames, durations = build_still(name, helper, work)
            frames_by_name[name] = frames
            out = ASSETS / f"{name}.gif"
            save_gif(frames, durations, out)
            total += out.stat().st_size
            print(f"  {out.relative_to(ROOT)}  {frames[0].width}×{frames[0].height}  "
                  f"{len(frames)} frames  {out.stat().st_size / 1024:.0f} KB")

    docs = ROOT / "docs"
    docs.mkdir(exist_ok=True)
    preview = docs / "preview.png"
    make_preview(frames_by_name, preview)
    print(f"  {preview.relative_to(ROOT)}  {preview.stat().st_size / 1024:.0f} KB")
    print(f"  total gif size: {total / 1024:.0f} KB")


if __name__ == "__main__":
    main()
