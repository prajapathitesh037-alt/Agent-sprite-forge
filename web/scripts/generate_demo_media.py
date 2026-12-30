#!/usr/bin/env python3
"""Generate original SpriteDoctor showcase images & animated GIFs from our 3 sample sheets.

Produces assets in both `assets/` (for README) and `web/public/showcase/` (for website).
Zero src/ reuse.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path
import sys
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SAMPLES_DIR = ROOT / "web" / "public" / "samples"
ASSETS_DIR = ROOT / "assets"
SHOWCASE_DIR = ROOT / "web" / "public" / "showcase"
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


def render_pair(
    sample_name: str,
    rows: int,
    cols: int,
    in_air: str | None,
    title: str,
    out_png: Path,
    out_gif: Path,
) -> tuple[int, int]:
    res = hs.analyse_and_fix(SAMPLES_DIR / sample_name, rows, cols, in_air_text=in_air, clean=True)
    frames = res["frames"]
    before_score = res["before"]["score"]
    after_score = res["after"]["score"]

    # Sheet comparison PNG
    before_sheet = hs._pack_sheet(frames, cols, cleaned=False)
    after_sheet = hs._pack_sheet(frames, cols, cleaned=True)
    sw, sh = before_sheet.size
    pad = 18
    header_h = 44
    card = Image.new("RGBA", (sw * 2 + pad * 3, sh + header_h + pad), (15, 23, 42, 255))
    d = ImageDraw.Draw(card)
    d.text((pad, 14), f"BEFORE ({title}) - Score: {before_score}/100", fill=(248, 113, 113, 255))
    d.text((pad * 2 + sw, 14), f"AFTER (SpriteDoctor) - Score: {after_score}/100", fill=(52, 211, 153, 255))

    chk_left = checker_bg(sw, sh)
    chk_left.alpha_composite(before_sheet)
    chk_right = checker_bg(sw, sh)
    chk_right.alpha_composite(after_sheet)
    card.paste(chk_left, (pad, header_h))
    card.paste(chk_right, (pad * 2 + sw, header_h))
    card.save(out_png)

    # Animated Before / After GIF
    scale = max(2, min(3, 192 // max(frames[0].width, frames[0].height)))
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
        gd.text((g_pad * 2 + fw, 12), f"AFTER: {after_score}/100", fill=(52, 211, 153, 255))

        left_box = checker_bg(fw, fh, cell=10)
        left_box.alpha_composite(raw_img)
        right_box = checker_bg(fw, fh, cell=10)
        right_box.alpha_composite(clean_img)

        canvas.paste(left_box, (g_pad, g_head))
        canvas.paste(right_box, (g_pad * 2 + fw, g_head))
        gif_frames.append(canvas.convert("P", palette=Image.Palette.ADAPTIVE))

    gif_frames[0].save(
        out_gif,
        save_all=True,
        append_images=gif_frames[1:],
        duration=120,
        loop=0,
    )
    return before_score, after_score


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    SHOWCASE_DIR.mkdir(parents=True, exist_ok=True)

    k = render_pair(
        "knight-messy-2x4.png", 2, 4, "5", "Knight Run",
        ASSETS_DIR / "spritedoctor-before-after.png",
        ASSETS_DIR / "spritedoctor-demo.gif",
    )
    # Mirror knight showcase into web/public/showcase too
    (SHOWCASE_DIR / "knight-before-after.png").write_bytes((ASSETS_DIR / "spritedoctor-before-after.png").read_bytes())
    (SHOWCASE_DIR / "knight-demo.gif").write_bytes((ASSETS_DIR / "spritedoctor-demo.gif").read_bytes())

    s = render_pair(
        "slime-bounce-1x4.png", 1, 4, "2", "Slime Bounce",
        ASSETS_DIR / "slime-before-after.png",
        ASSETS_DIR / "slime-demo.gif",
    )
    (SHOWCASE_DIR / "slime-before-after.png").write_bytes((ASSETS_DIR / "slime-before-after.png").read_bytes())
    (SHOWCASE_DIR / "slime-demo.gif").write_bytes((ASSETS_DIR / "slime-demo.gif").read_bytes())

    b = render_pair(
        "bot-attack-2x3.png", 2, 3, None, "Cyber Bot Slash",
        ASSETS_DIR / "bot-before-after.png",
        ASSETS_DIR / "bot-demo.gif",
    )
    (SHOWCASE_DIR / "bot-before-after.png").write_bytes((ASSETS_DIR / "bot-before-after.png").read_bytes())
    (SHOWCASE_DIR / "bot-demo.gif").write_bytes((ASSETS_DIR / "bot-demo.gif").read_bytes())

    print(f"Knight: {k}, Slime: {s}, Bot: {b}")


if __name__ == "__main__":
    main()
