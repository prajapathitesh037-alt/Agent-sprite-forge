#!/usr/bin/env python3
"""Generate clean original sample sprite sheets for SpriteDoctor (no src/ reuse).

Creates a 2x4 messy AI-style character run+hop sheet in web/public/samples/
with intentional defects that SpriteDoctor can diagnose and fix:
  - Opaque flat-ish magenta backdrop (#ef18eb with slight AI border noise)
  - Enclosed background loop under the raised arm/between legs
  - Unaligned feet Y jitter across grounded frames
  - One clear "in the air" jump frame (frame 5)
  - One frame touching the right cell edge (frame 3)
  - One near-duplicate pair (frames 6 and 7)
"""
from __future__ import annotations

from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parents[1] / "public" / "samples"
CELL_W = 96
CELL_H = 96
ROWS = 2
COLS = 4

BG = (238, 24, 232)
OUTLINE = (24, 22, 36)
ARMOR_LIGHT = (98, 168, 245)
ARMOR_DARK = (52, 102, 178)
CAPE = (224, 72, 92)
SKIN = (246, 206, 166)
VISOR = (245, 228, 112)
BOOT = (82, 54, 44)


def draw_bot_knight(
    *,
    dx: int = 0,
    dy: int = 0,
    stride: int = 0,
    arm_loop: bool = False,
    cape_flare: int = 0,
    scale_h: float = 1.0,
) -> Image.Image:
    """Draw one crisp pixel-art-inspired knight frame on transparent canvas."""
    img = Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Base anchor around x=48, foot_y=84 + dy
    cx = 48 + dx
    foot_y = 84 + dy
    body_h = int(round(44 * scale_h))
    hip_y = foot_y - int(round(16 * scale_h))
    shoulder_y = hip_y - int(round(18 * scale_h))
    head_top = foot_y - body_h

    # Cape behind
    cape_pts = [
        (cx - 8, shoulder_y + 2),
        (cx - 20 - cape_flare, hip_y + 6),
        (cx - 10 - cape_flare // 2, hip_y + 8),
        (cx - 2, hip_y),
    ]
    d.polygon(cape_pts, fill=CAPE + (255,), outline=OUTLINE + (255,))

    # Back leg
    back_x = cx - 4 - stride
    d.rectangle((back_x - 3, hip_y, back_x + 3, foot_y - 4), fill=ARMOR_DARK + (255,), outline=OUTLINE + (255,))
    d.rectangle((back_x - 3, foot_y - 5, back_x + 6, foot_y), fill=BOOT + (255,), outline=OUTLINE + (255,))

    # Front leg
    front_x = cx + 4 + stride
    d.rectangle((front_x - 3, hip_y, front_x + 3, foot_y - 4), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))
    d.rectangle((front_x - 3, foot_y - 5, front_x + 7, foot_y), fill=BOOT + (255,), outline=OUTLINE + (255,))

    # Torso
    d.rectangle((cx - 10, shoulder_y, cx + 10, hip_y + 2), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))
    d.rectangle((cx - 6, shoulder_y + 3, cx + 6, hip_y - 2), fill=ARMOR_DARK + (255,))

    # Arm forming an enclosed loop with the torso when arm_loop=True
    if arm_loop:
        d.line([(cx + 8, shoulder_y + 3), (cx + 20, shoulder_y + 6), (cx + 18, hip_y - 1), (cx + 8, hip_y - 2)],
               fill=OUTLINE + (255,), width=5)
        d.line([(cx + 8, shoulder_y + 3), (cx + 20, shoulder_y + 6), (cx + 18, hip_y - 1), (cx + 8, hip_y - 2)],
               fill=ARMOR_LIGHT + (255,), width=3)
    else:
        d.rectangle((cx + 7, shoulder_y + 2, cx + 15, hip_y + 2), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))

    # Helmet / head
    d.rectangle((cx - 11, head_top, cx + 11, shoulder_y + 1), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))
    d.rectangle((cx - 7, head_top + 3, cx + 9, shoulder_y - 2), fill=SKIN + (255,))
    d.rectangle((cx - 2, head_top + 5, cx + 9, head_top + 10), fill=VISOR + (255,), outline=OUTLINE + (255,))

    # Plume on top
    d.polygon([(cx - 4, head_top), (cx - 10 - cape_flare // 2, head_top - 6), (cx + 3, head_top)],
              fill=CAPE + (255,), outline=OUTLINE + (255,))
    return img


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGB", (CELL_W * COLS, CELL_H * ROWS), BG)
    rng = np.random.default_rng(42)

    # Slight AI-like backdrop compression noise (+-6 RGB)
    arr = np.asarray(sheet, dtype=np.int16)
    noise = rng.integers(-6, 7, size=arr.shape, dtype=np.int16)
    noisy_bg = np.clip(arr + noise, 0, 255).astype(np.uint8)
    sheet = Image.fromarray(noisy_bg, "RGB")

    specs = [
        # Row 0: messy horizontal offsets + jittery feet + enclosed arm loop + edge touch
        {"dx": -8, "dy": -5, "stride": 2, "arm_loop": True, "cape_flare": 2, "scale_h": 1.0},
        {"dx": 5, "dy": 4, "stride": 8, "arm_loop": False, "cape_flare": 5, "scale_h": 1.02},
        {"dx": -3, "dy": -3, "stride": 12, "arm_loop": True, "cape_flare": 7, "scale_h": 0.98},
        {"dx": 33, "dy": 2, "stride": 6, "arm_loop": False, "cape_flare": 4, "scale_h": 1.0},   # touches right edge
        # Row 1: jump frame + landing + near-duplicate pair
        {"dx": -4, "dy": 5, "stride": 10, "arm_loop": False, "cape_flare": 6, "scale_h": 0.96},
        {"dx": 2, "dy": -16, "stride": 9, "arm_loop": True, "cape_flare": 10, "scale_h": 1.0},  # in the air!
        {"dx": 6, "dy": -2, "stride": 3, "arm_loop": False, "cape_flare": 2, "scale_h": 1.0},
        {"dx": 6, "dy": -2, "stride": 3, "arm_loop": False, "cape_flare": 2, "scale_h": 1.0},   # near-duplicate of frame 6
    ]

    for idx, spec in enumerate(specs):
        r, c = divmod(idx, COLS)
        frame = draw_bot_knight(**spec)
        sheet.paste(frame, (c * CELL_W, r * CELL_H), frame)

    out_path = OUT_DIR / "knight-messy-2x4.png"
    sheet.save(out_path)
    print(f"Wrote {out_path} ({sheet.size[0]}x{sheet.size[1]})")


if __name__ == "__main__":
    main()
