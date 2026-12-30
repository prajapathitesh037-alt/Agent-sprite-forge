#!/usr/bin/env python3
"""Generate 3 original sample sprite sheets for SpriteDoctor (no src/ reuse).

1. knight-messy-2x4.png  — 2x4 noisy magenta backdrop, feet jitter, enclosed arm loop, jump frame, edge touch, near-dup
2. slime-bounce-1x4.png  — 1x4 native alpha slime bounce with squishy scale + airborne frame
3. bot-attack-2x3.png    — 2x3 green-screen retro bot slash with enclosed gap and jitter
"""
from __future__ import annotations

from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parents[1] / "public" / "samples"
CELL_W = 96
CELL_H = 96

BG_MAGENTA = (238, 24, 232)
BG_GREEN = (32, 224, 68)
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
    img = Image.new("RGBA", (CELL_W, CELL_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    cx = 48 + dx
    foot_y = 84 + dy
    body_h = int(round(44 * scale_h))
    hip_y = foot_y - int(round(16 * scale_h))
    shoulder_y = hip_y - int(round(18 * scale_h))
    head_top = foot_y - body_h

    cape_pts = [
        (cx - 8, shoulder_y + 2),
        (cx - 20 - cape_flare, hip_y + 6),
        (cx - 10 - cape_flare // 2, hip_y + 8),
        (cx - 2, hip_y),
    ]
    d.polygon(cape_pts, fill=CAPE + (255,), outline=OUTLINE + (255,))

    back_x = cx - 4 - stride
    d.rectangle((back_x - 3, hip_y, back_x + 3, foot_y - 4), fill=ARMOR_DARK + (255,), outline=OUTLINE + (255,))
    d.rectangle((back_x - 3, foot_y - 5, back_x + 6, foot_y), fill=BOOT + (255,), outline=OUTLINE + (255,))

    front_x = cx + 4 + stride
    d.rectangle((front_x - 3, hip_y, front_x + 3, foot_y - 4), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))
    d.rectangle((front_x - 3, foot_y - 5, front_x + 7, foot_y), fill=BOOT + (255,), outline=OUTLINE + (255,))

    d.rectangle((cx - 10, shoulder_y, cx + 10, hip_y + 2), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))
    d.rectangle((cx - 6, shoulder_y + 3, cx + 6, hip_y - 2), fill=ARMOR_DARK + (255,))

    if arm_loop:
        d.line([(cx + 8, shoulder_y + 3), (cx + 20, shoulder_y + 6), (cx + 18, hip_y - 1), (cx + 8, hip_y - 2)],
               fill=OUTLINE + (255,), width=5)
        d.line([(cx + 8, shoulder_y + 3), (cx + 20, shoulder_y + 6), (cx + 18, hip_y - 1), (cx + 8, hip_y - 2)],
               fill=ARMOR_LIGHT + (255,), width=3)
    else:
        d.rectangle((cx + 7, shoulder_y + 2, cx + 15, hip_y + 2), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))

    d.rectangle((cx - 11, head_top, cx + 11, shoulder_y + 1), fill=ARMOR_LIGHT + (255,), outline=OUTLINE + (255,))
    d.rectangle((cx - 7, head_top + 3, cx + 9, shoulder_y - 2), fill=SKIN + (255,))
    d.rectangle((cx - 2, head_top + 5, cx + 9, head_top + 10), fill=VISOR + (255,), outline=OUTLINE + (255,))

    d.polygon([(cx - 4, head_top), (cx - 10 - cape_flare // 2, head_top - 6), (cx + 3, head_top)],
              fill=CAPE + (255,), outline=OUTLINE + (255,))
    return img


def make_knight_sheet() -> None:
    sheet = Image.new("RGB", (CELL_W * 4, CELL_H * 2), BG_MAGENTA)
    rng = np.random.default_rng(42)
    arr = np.asarray(sheet, dtype=np.int16)
    noise = rng.integers(-6, 7, size=arr.shape, dtype=np.int16)
    sheet = Image.fromarray(np.clip(arr + noise, 0, 255).astype(np.uint8), "RGB")

    specs = [
        {"dx": -8, "dy": -5, "stride": 2, "arm_loop": True, "cape_flare": 2, "scale_h": 1.0},
        {"dx": 5, "dy": 4, "stride": 8, "arm_loop": False, "cape_flare": 5, "scale_h": 1.02},
        {"dx": -3, "dy": -3, "stride": 12, "arm_loop": True, "cape_flare": 7, "scale_h": 0.98},
        {"dx": 33, "dy": 2, "stride": 6, "arm_loop": False, "cape_flare": 4, "scale_h": 1.0},
        {"dx": -4, "dy": 5, "stride": 10, "arm_loop": False, "cape_flare": 6, "scale_h": 0.96},
        {"dx": 2, "dy": -16, "stride": 9, "arm_loop": True, "cape_flare": 10, "scale_h": 1.0},
        {"dx": 6, "dy": -2, "stride": 3, "arm_loop": False, "cape_flare": 2, "scale_h": 1.0},
        {"dx": 6, "dy": -2, "stride": 3, "arm_loop": False, "cape_flare": 2, "scale_h": 1.0},
    ]
    for idx, spec in enumerate(specs):
        r, c = divmod(idx, 4)
        frame = draw_bot_knight(**spec)
        sheet.paste(frame, (c * CELL_W, r * CELL_H), frame)
    sheet.save(OUT_DIR / "knight-messy-2x4.png")


def make_slime_sheet() -> None:
    cell = 64
    sheet = Image.new("RGBA", (cell * 4, cell), (0, 0, 0, 0))
    specs = [
        # (dx, dy, half_w, height)
        (-4, 4, 18, 22),   # squash grounded
        (3, 0, 14, 28),    # stretch grounded
        (0, -14, 13, 26),  # airborne jump!
        (-2, 2, 16, 24),   # settle grounded
    ]
    for i, (dx, dy, hw, h) in enumerate(specs):
        frame = Image.new("RGBA", (cell, cell), (0, 0, 0, 0))
        d = ImageDraw.Draw(frame)
        cx = 32 + dx
        foot_y = 52 + dy
        top_y = foot_y - h
        d.rounded_rectangle((cx - hw, top_y, cx + hw, foot_y), radius=10,
                            fill=(74, 222, 128, 255), outline=(20, 83, 45, 255), width=2)
        d.rounded_rectangle((cx - hw + 5, top_y + 4, cx + hw - 6, top_y + 10), radius=4,
                            fill=(187, 247, 208, 220))
        # Cute eyes
        eye_y = top_y + max(8, h // 3)
        d.ellipse((cx - 7, eye_y, cx - 2, eye_y + 6), fill=(15, 23, 42, 255))
        d.ellipse((cx + 3, eye_y, cx + 8, eye_y + 6), fill=(15, 23, 42, 255))
        sheet.paste(frame, (i * cell, 0), frame)
    sheet.save(OUT_DIR / "slime-bounce-1x4.png")


def make_bot_slash_sheet() -> None:
    cell = 80
    sheet = Image.new("RGB", (cell * 3, cell * 2), BG_GREEN)
    rng = np.random.default_rng(99)
    arr = np.asarray(sheet, dtype=np.int16)
    noise = rng.integers(-5, 6, size=arr.shape, dtype=np.int16)
    sheet = Image.fromarray(np.clip(arr + noise, 0, 255).astype(np.uint8), "RGB")

    specs = [
        # (dx, dy, blade_angle_offset, loop_arm)
        (-6, 3, -12, True),
        (4, -3, -6, True),
        (0, 4, 8, False),
        (6, -2, 18, False),
        (-3, 2, 10, False),
        (-2, 0, 2, True),
    ]
    for i, (dx, dy, blade_dy, loop_arm) in enumerate(specs):
        r, c = divmod(i, 3)
        frame = Image.new("RGBA", (cell, cell), (0, 0, 0, 0))
        d = ImageDraw.Draw(frame)
        cx = 38 + dx
        foot_y = 68 + dy
        # Legs
        d.rectangle((cx - 10, foot_y - 16, cx - 4, foot_y), fill=(71, 85, 105, 255), outline=OUTLINE + (255,))
        d.rectangle((cx + 4, foot_y - 16, cx + 10, foot_y), fill=(100, 116, 139, 255), outline=OUTLINE + (255,))
        # Body
        d.rectangle((cx - 12, foot_y - 36, cx + 12, foot_y - 15), fill=(249, 115, 22, 255), outline=OUTLINE + (255,))
        # Head + cyan visor
        d.rectangle((cx - 9, foot_y - 50, cx + 9, foot_y - 35), fill=(226, 232, 240, 255), outline=OUTLINE + (255,))
        d.rectangle((cx - 3, foot_y - 46, cx + 8, foot_y - 41), fill=(34, 211, 238, 255), outline=OUTLINE + (255,))
        # Enclosed handle loop
        if loop_arm:
            d.line([(cx - 12, foot_y - 32), (cx - 20, foot_y - 26), (cx - 12, foot_y - 20)],
                   fill=OUTLINE + (255,), width=4)
        # Energy blade
        d.polygon(
            [
                (cx + 12, foot_y - 28),
                (cx + 30, foot_y - 32 + blade_dy),
                (cx + 28, foot_y - 22 + blade_dy),
            ],
            fill=(56, 189, 248, 255),
            outline=OUTLINE + (255,),
        )
        sheet.paste(frame, (c * cell, r * cell), frame)
    sheet.save(OUT_DIR / "bot-attack-2x3.png")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    make_knight_sheet()
    make_slime_sheet()
    make_bot_slash_sheet()
    print("Generated 3 sample sheets in", OUT_DIR)


if __name__ == "__main__":
    main()
