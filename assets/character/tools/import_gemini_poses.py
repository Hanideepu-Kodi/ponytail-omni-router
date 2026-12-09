"""Imports pose drawings generated on a flat green background.

Dev tool only (the app never writes files). For each <pose>.jpeg/.png in the
input folder it removes the green background (chroma key with a soft edge),
removes green spill from the outline, scales to the stage canvas and writes
assets/character/poses/<pose>.webp.

    python assets/character/tools/import_gemini_poses.py <folder> [--sheet out.png]

Needs Pillow and numpy.
"""
import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "poses"
CANVAS = (1152, 1536)   # 3:4, head to mid-thigh
KEY_SOLID = 40          # greenness below this is fully opaque character
KEY_CLEAR = 110         # greenness above this is fully transparent background


def key_out_green(image: Image.Image) -> Image.Image:
    rgb = np.asarray(image.convert("RGB")).astype(np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    greenness = g - np.maximum(r, b)
    alpha = np.clip((KEY_CLEAR - greenness) / (KEY_CLEAR - KEY_SOLID), 0.0, 1.0)
    # The character has no green in it, so any leftover green is background spill.
    g = np.minimum(g, np.maximum(r, b))
    out = np.dstack([r, g, b, alpha * 255]).round().astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--sheet", help="also write a contact sheet PNG on the stage colour")
    args = parser.parse_args()

    sources = sorted(p for p in args.folder.iterdir() if p.suffix.lower() in {".jpeg", ".jpg", ".png"})
    OUT.mkdir(exist_ok=True)
    done = []
    for source in sources:
        keyed = key_out_green(Image.open(source)).resize(CANVAS, Image.LANCZOS)
        keyed.save(OUT / f"{source.stem}.webp", "WEBP", quality=90, alpha_quality=100, method=6)
        done.append((source.stem, keyed))
        print("wrote", source.stem)

    if args.sheet and done:
        tw, th = 288, 384
        cols = min(6, len(done))
        sheet = Image.new("RGBA", (cols * tw, math.ceil(len(done) / cols) * (th + 18)), (57, 10, 26, 255))
        for i, (name, image) in enumerate(done):
            x, y = (i % cols) * tw, (i // cols) * (th + 18)
            sheet.alpha_composite(image.resize((tw, th), Image.LANCZOS), (x, y + 18))
            ImageDraw.Draw(sheet).text((x + 4, y + 3), name, fill="white")
        sheet.save(args.sheet)


if __name__ == "__main__":
    main()
