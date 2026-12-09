"""Builds placeholder stop-motion pose frames from canonical-master.png.

Dev tool only (the app never writes files). It cuts the canonical art into a
paper-cutout puppet (body, head, two forearms), poses the pieces, and writes
one WebP per frame to assets/character/poses/. Hand-drawn pose art replaces
these files later under the same names; see assets/character/SPRITE.md.

    python assets/character/tools/make_placeholder_poses.py [--sheet out.png]

Needs Pillow and numpy.
"""
import argparse
import math
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "canonical-master.png"
OUT = HERE.parent / "poses"

# Measured on the 1024x1536 canonical canvas.
HEAD_CUT_Y = 232          # just under the chin
HEAD_PIVOT = (512, 252)   # inside the neck
ARMS = {
    # screen-left arm (the character's right) and screen-right arm
    "L": {"x": (190, 339), "pivot": (281, 575), "cuff": (205, 520, 362, 640)},
    "R": {"x": (680, 835), "pivot": (737, 578), "cuff": (660, 520, 815, 640)},
}
FOREARM_TOP = 560         # below this, skin and the outline belong to the forearm
FOREARM_SOLID_Y = 640     # below this, every opaque pixel in the column is forearm
HAND_BOTTOM_Y = 915       # the fingertips end here; trousers and shoes are below
HEAD_KEEP_Y = 196         # the body keeps the jaw and neck under the head so tilts leave no gap
EXTENSION = 46            # hidden skin added above the cut so rotations show no gap

# Angles are clockwise degrees on screen, measured from hanging straight down.
# For the left arm positive swings it outward and up; for the right arm, negative.
# "front": draw the forearm over the torso (crossing the body).
POSES = {
    "neutral": [{}],
    "point": [{"R": -82, "head": 3}],
    "shrug": [{"L": 42, "R": -42, "head": -4, "lift": -6}],
    "think": [{"L": (-152, "front"), "head": 5}],
    "nod": [{"head_dy": 9, "head": 1}, {}],
    "cross_arms": [{"L": (-96, "front"), "R": (96, "front"), "head": -2}],
    "facepalm": [{"L": (-166, "front", (24, -118)), "head": 7, "head_dy": 8}],
    "wave": [{"L": 138, "head": -3}, {"L": 166, "head": -3}],
    "thumbs_up": [{"R": -122, "head": 3, "lift": -3}],
    "hands_up": [{"L": 150, "R": -150, "lift": -5}],
}


def load():
    image = Image.open(SOURCE).convert("RGBA")
    return np.array(image)


def masks(px):
    h, w, _ = px.shape
    r, g, b, a = (px[..., i].astype(int) for i in range(4))
    ys, xs = np.mgrid[0:h, 0:w]
    opaque = a > 8
    shirt = (b > r + 8) & (r + g + b > 150)

    head = opaque & (ys < HEAD_CUT_Y) & ~shirt
    arms = {}
    for side, spec in ARMS.items():
        x0, x1 = spec["x"]
        column = (xs >= x0) & (xs < x1) & opaque
        skin = r > b + 15
        arms[side] = column & (ys < HAND_BOTTOM_Y) & (((ys >= FOREARM_TOP) & skin) | (ys >= FOREARM_SOLID_Y))
    return head, arms


def layer(px, mask):
    out = np.zeros_like(px)
    out[mask] = px[mask]
    return out


def extend_up(arr, mask):
    """Paints hidden skin above the forearm's cut edge, column by column."""
    out = arr.copy()
    for x in np.where(mask.any(axis=0))[0]:
        top = int(np.argmax(mask[:, x]))
        sample = arr[min(top + 4, arr.shape[0] - 1), x]
        if sample[3] == 0:
            continue
        out[max(0, top - EXTENSION):top, x] = sample
    return out


def rotated(arr, degrees, pivot, offset=(0, 0)):
    image = Image.fromarray(arr)
    # PIL rotates counter-clockwise; our angles are clockwise on screen.
    image = image.rotate(-degrees, resample=Image.BICUBIC, center=pivot, translate=offset)
    return image


def build_pieces():
    px = load()
    head_mask, arm_masks = masks(px)
    ys = np.arange(px.shape[0])[:, None]
    body_mask = (px[..., 3] > 0) & ~(head_mask & (ys < HEAD_KEEP_Y))
    for mask in arm_masks.values():
        body_mask &= ~mask
    body = Image.fromarray(layer(px, body_mask))
    pieces = {
        "body": body,
        "head": layer(px, head_mask),
        # the cuffs come from the body layer, so they carry no leftover skin
        "cuffs": {side: body.crop(spec["cuff"]) for side, spec in ARMS.items()},
    }
    for side, mask in arm_masks.items():
        pieces[side] = layer(px, mask)
        pieces[side + "_extended"] = extend_up(pieces[side], mask)
    return pieces


def arm_spec(value):
    if value is None:
        return 0, "back", (0, 0)
    if isinstance(value, (int, float)):
        return value, "back", (0, 0)
    angle, place, *rest = value
    return angle, place, rest[0] if rest else (0, 0)


def render(pieces, frame):
    size = pieces["body"].size
    canvas = Image.new("RGBA", size)
    arms = {side: arm_spec(frame.get(side)) for side in ARMS}

    def draw_arm(side):
        angle, _, offset = arms[side]
        # a forearm moved away from its sleeve would show the hidden extension
        piece = pieces[side] if offset != (0, 0) else pieces[side + "_extended"]
        canvas.alpha_composite(rotated(piece, angle, ARMS[side]["pivot"], offset))

    for side, (_, place, _) in arms.items():
        if place == "back":
            draw_arm(side)
    canvas.alpha_composite(pieces["body"])
    head = rotated(pieces["head"], frame.get("head", 0), HEAD_PIVOT, (0, frame.get("head_dy", 0)))
    canvas.alpha_composite(head)
    for side in ("L", "R"):
        if arms[side][1] == "front":
            draw_arm(side)
            # the sleeve cuff covers where the forearm enters it
            x0, y0, _, _ = ARMS[side]["cuff"]
            cuff = pieces["cuffs"][side]
            canvas.alpha_composite(cuff, (x0, y0))
    lift = frame.get("lift", 0)
    if lift:
        canvas = Image.fromarray(np.roll(np.array(canvas), lift, axis=0))
    return canvas


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sheet", help="also write a contact sheet PNG here")
    args = parser.parse_args()

    OUT.mkdir(exist_ok=True)
    pieces = build_pieces()
    frames = []
    for pose, pose_frames in POSES.items():
        for index, frame in enumerate(pose_frames, start=1):
            image = render(pieces, frame)
            image.save(OUT / f"{pose}_{index}.webp", "WEBP", quality=90, alpha_quality=100, method=6)
            frames.append((f"{pose}_{index}", image))
    print(f"wrote {len(frames)} frames to {OUT}")

    if args.sheet:
        thumb_w, thumb_h = 256, 384
        cols = 6
        rows = math.ceil(len(frames) / cols)
        sheet = Image.new("RGBA", (cols * thumb_w, rows * (thumb_h + 20)), (57, 10, 26, 255))
        for i, (name, image) in enumerate(frames):
            x, y = (i % cols) * thumb_w, (i // cols) * (thumb_h + 20)
            sheet.alpha_composite(image.resize((thumb_w, thumb_h), Image.LANCZOS), (x, y + 20))
            from PIL import ImageDraw
            ImageDraw.Draw(sheet).text((x + 6, y + 4), name, fill="white")
        sheet.save(args.sheet)


if __name__ == "__main__":
    main()
