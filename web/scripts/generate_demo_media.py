#!/usr/bin/env python3
"""Generate original SpriteDoctor README visuals from our Phase 1 sample sheet.

Produces:
  - assets/spritedoctor-before-after.png
  - assets/spritedoctor-demo.gif
Does NOT reuse any art from src/.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path
import sys
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = ROOT / "web" / "public" / "samples" / "knight-messy-2x4.png"
ASSETS_DIR = ROOT / "assets"
HEALTH_SCRIPT = ROOT / "skills" / "spritefix" / "scripts" / "health_score.py"

spec = importlib.util.spec_from_file_location("spritefix_health", HEALTH_SCRIPT)
assert spec and spec.loader
hs = importlib.util.module_from_spec(spec)
sys.modules["spritefix_health"] = hs
spec.loader.exec_module(hs)


def checker_bg(w: int, h: int, cell: int = 8) -> Image.Image:
    img = Image.new("RGBA", (w, h), (30, 41, 59, 255))
    d = ImageDraw.Draw(img)
    for y in range(0, h, cell):
        for x in range(0, w, cell):
            if ((x // cell) + (y // cell)) % 2 == 1:
                d.rectangle((x, y, x + cell - 1, y + cell - 1), fill=(40, 53, 72, 255))
    return img


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    res = hs.analyse_and_fix(SAMPLE, 2, 4, in_air_text="5", clean=True)
    frames = res["frames"]
    before_score = res["before"]["score"]
    after_score = res["after"]["score"]

    # 1. Before / After full sheet comparison PNG
    before_sheet = hs._pack_sheet(frames, 4, cleaned=False)
    after_sheet = hs._pack_sheet(frames, 4, cleaned=True)
    sw, sh = before_sheet.size
    pad = 20
    header_h = 44
    card = Image.new("RGBA", (sw * 2 + pad * 3, sh + header_h + pad), (15, 23, 42, 255))
    d = ImageDraw.Draw(card)
    d.text((pad, 14), f"BEFORE (Raw AI Sheet) - Score: {before_score}/100", fill=(248, 113, 113, 255))
    d.text((pad * 2 + sw, 14), f"AFTER (SpriteDoctor) - Score: {after_score}/100", fill=(52, 211, 153, 255))

    chk_left = checker_bg(sw, sh)
    chk_left.alpha_composite(before_sheet)
    chk_right = checker_bg(sw, sh)
    chk_right.alpha_composite(after_sheet)
    card.paste(chk_left, (pad, header_h))
    card.paste(chk_right, (pad * 2 + sw, header_h))
    card.save(ASSETS_DIR / "spritedoctor-before-after.png")

    # 2. Animated Demo GIF (2x scaled frames side by side)
    scale = 2
    fw, fh = frames[0].width * scale, frames[0].height * scale
    g_pad = 16
    g_head = 40
    gw, gh = fw * 2 + g_pad * 3, fh + g_head + g_pad
    gif_frames: list[Image.Image] = []

    for f in frames:
        raw_img = Image.fromarray(f.raw, "RGBA").resize((fw, fh), Image.Resampling.NEAREST)
        shifted = hs.shift_frame_pixels(f.cleaned, f.offset_x, f.offset_y)
        clean_img = Image.fromarray(shifted, "RGBA").resize((fw, fh), Image.Resampling.NEAREST)

        canvas = Image.new("RGBA", (gw, gh), (15, 23, 42, 255))
        gd = ImageDraw.Draw(canvas)
        gd.text((g_pad, 12), f"BEFORE: {before_score}/100", fill=(248, 113, 113, 255))
        gd.text((g_pad * 2 + fw, 12), f"AFTER: {after_score}/100 (SpriteDoctor)", fill=(52, 211, 153, 255))

        left_box = checker_bg(fw, fh, cell=10)
        left_box.alpha_composite(raw_img)
        right_box = checker_bg(fw, fh, cell=10)
        right_box.alpha_composite(clean_img)

        canvas.paste(left_box, (g_pad, g_head))
        canvas.paste(right_box, (g_pad * 2 + fw, g_head))
        gif_frames.append(canvas.convert("P", palette=Image.Palette.ADAPTIVE))

    gif_frames[0].save(
        ASSETS_DIR / "spritedoctor-demo.gif",
        save_all=True,
        append_images=gif_frames[1:],
        duration=110,
        loop=0,
    )
    print(f"Generated {ASSETS_DIR / 'spritedoctor-before-after.png'} and {ASSETS_DIR / 'spritedoctor-demo.gif'}")


if __name__ == "__main__":
    main()
