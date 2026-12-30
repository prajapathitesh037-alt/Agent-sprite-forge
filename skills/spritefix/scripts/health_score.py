#!/usr/bin/env python3
"""SpriteDoctor CLI skill tool: check, clean, align, and score a sprite sheet.

Produces one ASCII JSON line on stdout and writes a self-contained HTML
before/after report, JSON report, and before/after PNG sheets into a new
--output-dir (never replacing an existing directory). Works with no API key.

Usage:
  python "<skill-dir>/scripts/health_score.py" --sheet sheet.png --rows 2 --cols 4 --output-dir out/check
"""
from __future__ import annotations

import argparse
import base64
from dataclasses import dataclass
import html
import io
import json
import math
from pathlib import Path
import sys
from typing import Any, Sequence

import numpy as np
from PIL import Image

_HERE = str(Path(__file__).resolve().parent)
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import forge_core  # noqa: E402  (this skill's vendored copy)

TOOL = {"name": "health_score.py", "version": forge_core.FORGE_PACKAGE_VERSION}
SCHEMA = "spritefix.health_score.v1"
SOLID_ALPHA_THRESHOLD = 127
VISIBLE_ALPHA_THRESHOLD = 16
DISCLAIMER = "Rough guide only: measures technical cleanup and alignment, not artistic quality."


class SpriteFixError(ValueError):
    """User-facing input or validation error."""


@dataclass
class FrameData:
    index: int
    width: int
    height: int
    raw: np.ndarray
    cleaned: np.ndarray
    offset_x: int = 0
    offset_y: int = 0
    in_air: bool = False
    empty: bool = False


def _half_up_round(value: float) -> int:
    return int(math.floor(value + 0.5))


def has_real_transparency(rgba: np.ndarray) -> bool:
    total = rgba.shape[0] * rgba.shape[1]
    if total == 0:
        return False
    non_opaque = int((rgba[..., 3] < 250).sum())
    return non_opaque >= max(1, total * 0.005)


def sample_corner_color(rgba: np.ndarray) -> tuple[int, int, int]:
    height, width = rgba.shape[:2]
    patch = max(1, min(4, min(width, height) // 8))
    corners = (
        (0, 0),
        (max(0, width - patch), 0),
        (0, max(0, height - patch)),
        (max(0, width - patch), max(0, height - patch)),
    )
    samples = []
    for cx, cy in corners:
        block = rgba[cy:cy + patch, cx:cx + patch]
        opaque = block[block[..., 3] >= 128]
        if opaque.size:
            samples.append(opaque[:, :3])
    if not samples:
        return (255, 0, 255)
    stacked = np.concatenate(samples, axis=0)
    mid = len(stacked) // 2
    r = int(np.sort(stacked[:, 0])[mid])
    g = int(np.sort(stacked[:, 1])[mid])
    b = int(np.sort(stacked[:, 2])[mid])
    return (r, g, b)


def slice_sheet(rgba: np.ndarray, rows: int, cols: int) -> tuple[int, int, list[np.ndarray]]:
    height, width = rgba.shape[:2]
    if rows < 1 or cols < 1:
        raise SpriteFixError("--rows and --cols must be positive integers.")
    if width < cols or height < rows:
        raise SpriteFixError(f"A {width}x{height} sheet cannot be sliced into {rows}x{cols} cells.")
    boxes = forge_core.rounded_grid_boxes(width, height, rows, cols)
    cell_w = max(x1 - x0 for x0, _y0, x1, _y1 in boxes)
    cell_h = max(y1 - y0 for _x0, y0, _x1, y1 in boxes)
    frames: list[np.ndarray] = []
    for x0, y0, x1, y1 in boxes:
        canvas = np.zeros((cell_h, cell_w, 4), dtype=np.uint8)
        bw, bh = x1 - x0, y1 - y0
        canvas[:bh, :bw] = rgba[y0:y1, x0:x1]
        frames.append(canvas)
    return cell_w, cell_h, frames


def clean_background(
    rgba: np.ndarray,
    *,
    mode: str = "auto",
    tolerance: float = 36.0,
    remove_enclosed_gaps: bool = True,
    soften_edges: bool = False,
    remove_spill: bool = True,
    bg_color: tuple[int, int, int] | None = None,
) -> tuple[np.ndarray, tuple[int, int, int], bool]:
    out = rgba.copy()
    height, width = out.shape[:2]
    sampled = bg_color if bg_color is not None else sample_corner_color(out)
    bg_arr = np.array(sampled, dtype=np.float32)

    keep_alpha = mode == "keep" or (mode == "auto" and has_real_transparency(out))
    used_flood = False

    rgb_f = out[..., :3].astype(np.float32)
    dist_sq = ((rgb_f - bg_arr) ** 2).sum(axis=-1)

    if not keep_alpha:
        used_flood = True
        tol_sq = float(tolerance) ** 2
        candidate = (out[..., 3] == 0) | (dist_sq <= tol_sq)
        labels, _ = forge_core.label_components(candidate, 4)
        border_labels = set(np.unique(labels[0, :]).tolist())
        border_labels.update(np.unique(labels[-1, :]).tolist())
        border_labels.update(np.unique(labels[:, 0]).tolist())
        border_labels.update(np.unique(labels[:, -1]).tolist())
        border_labels.discard(0)
        if border_labels:
            bg_mask = np.isin(labels, list(border_labels))
            out[bg_mask] = 0

    if remove_enclosed_gaps and (not keep_alpha or bg_color is not None):
        gap_tol = max(8.0, float(tolerance) * 0.85)
        gap_cand = (out[..., 3] > 0) & (dist_sq <= gap_tol ** 2)
        if gap_cand.any():
            labels, count = forge_core.label_components(gap_cand, 4)
            border_labels = set(np.unique(labels[0, :]).tolist())
            border_labels.update(np.unique(labels[-1, :]).tolist())
            border_labels.update(np.unique(labels[:, 0]).tolist())
            border_labels.update(np.unique(labels[:, -1]).tolist())
            border_labels.discard(0)
            areas = np.bincount(labels.ravel(), minlength=count + 1)
            drop_labels = [
                lbl for lbl in range(1, count + 1)
                if lbl not in border_labels and areas[lbl] >= 2
            ]
            if drop_labels:
                out[np.isin(labels, drop_labels)] = 0

    if remove_spill and (out[..., 3] == 0).any():
        transparent = out[..., 3] == 0
        dilated = forge_core.dilate_square(transparent, 2)
        boundary = (out[..., 3] > 0) & dilated
        spill_max_dist = max(120.0, float(tolerance) * 2.5)
        rgb_f = out[..., :3].astype(np.float32)
        dist = np.sqrt(((rgb_f - bg_arr) ** 2).sum(axis=-1))
        mask = boundary & (dist < spill_max_dist)
        if mask.any():
            r, g, b = rgb_f[mask, 0], rgb_f[mask, 1], rgb_f[mask, 2]
            d_vals = dist[mask]
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            bg_luma = 0.299 * sampled[0] + 0.587 * sampled[1] + 0.114 * sampled[2]
            strength = np.clip(1.0 - d_vals / spill_max_dist, 0.15, 1.0)
            nr = r - (sampled[0] - bg_luma) * strength * 0.8
            ng = g - (sampled[1] - bg_luma) * strength * 0.8
            nb = b - (sampled[2] - bg_luma) * strength * 0.8
            new_luma = 0.299 * nr + 0.587 * ng + 0.114 * nb
            shift = np.where(new_luma > 1.0, luma - new_luma, 0.0)
            out[mask, 0] = np.clip(np.floor(nr + shift * 0.4 + 0.5), 0, 255).astype(np.uint8)
            out[mask, 1] = np.clip(np.floor(ng + shift * 0.4 + 0.5), 0, 255).astype(np.uint8)
            out[mask, 2] = np.clip(np.floor(nb + shift * 0.4 + 0.5), 0, 255).astype(np.uint8)

    if soften_edges:
        alpha = out[..., 3]
        zero = alpha == 0
        padded = np.pad(zero, 1, mode="constant", constant_values=True)
        zero_neighbors = (
            padded[1:-1, :-2].astype(np.int32)
            + padded[1:-1, 2:].astype(np.int32)
            + padded[:-2, 1:-1].astype(np.int32)
            + padded[2:, 1:-1].astype(np.int32)
        )
        factor = np.ones((height, width), dtype=np.float32)
        factor[zero_neighbors == 2] = 0.72
        factor[zero_neighbors == 3] = 0.45
        factor[zero_neighbors == 4] = 0.25
        rim = (alpha > 0) & (zero_neighbors >= 2)
        out[rim, 3] = np.clip(np.floor(alpha[rim].astype(np.float32) * factor[rim] + 0.5), 0, 255).astype(np.uint8)

    return out, sampled, used_flood


def measure_frame_anchor(rgba: np.ndarray) -> dict[str, int] | None:
    threshold = SOLID_ALPHA_THRESHOLD
    ys, xs = np.nonzero(rgba[..., 3] > threshold)
    if ys.size == 0:
        threshold = VISIBLE_ALPHA_THRESHOLD
        ys, xs = np.nonzero(rgba[..., 3] > threshold)
    if ys.size == 0:
        return None
    min_x, max_x = int(xs.min()), int(xs.max())
    min_y, max_y = int(ys.min()), int(ys.max())
    char_h = max_y - min_y + 1
    band_rows = max(1, math.ceil(char_h * 0.1))
    band_top = max(min_y, max_y - band_rows + 1)
    band_xs = xs[ys >= band_top]
    foot_x = _half_up_round(float(band_xs.mean())) if band_xs.size else _half_up_round((min_x + max_x) / 2.0)
    return {
        "foot_x": foot_x,
        "foot_y": max_y,
        "min_x": min_x,
        "min_y": min_y,
        "max_x": max_x,
        "max_y": max_y,
        "width": max_x - min_x + 1,
        "height": char_h,
        "opaque_count": int(ys.size),
    }


def compute_auto_alignment(frames: Sequence[FrameData]) -> list[tuple[int, int]]:
    if not frames:
        return []
    anchors = [measure_frame_anchor(f.cleaned) for f in frames]
    height, width = frames[0].height, frames[0].width
    grounded_ys = [a["foot_y"] for f, a in zip(frames, anchors) if a is not None and not f.in_air]
    max_char_h = max((a["height"] for a in anchors if a is not None), default=0)

    target_y = _half_up_round(height * 0.88)
    if grounded_ys:
        sorted_ys = sorted(grounded_ys)
        target_y = sorted_ys[len(sorted_ys) // 2]
        target_y = max(target_y, min(height - 2, max_char_h))
    target_x = width // 2

    offsets: list[tuple[int, int]] = []
    for frame, anchor in zip(frames, anchors):
        if anchor is None:
            offsets.append((0, 0))
        else:
            ox = target_x - anchor["foot_x"]
            oy = frame.offset_y if frame.in_air else target_y - anchor["foot_y"]
            offsets.append((ox, oy))
    return offsets


def shift_frame_pixels(rgba: np.ndarray, offset_x: int, offset_y: int) -> np.ndarray:
    dx, dy = int(round(offset_x)), int(round(offset_y))
    if dx == 0 and dy == 0:
        return rgba.copy()
    height, width = rgba.shape[:2]
    out = np.zeros_like(rgba)
    src_x0 = max(0, -dx)
    src_x1 = min(width, width - dx)
    src_y0 = max(0, -dy)
    src_y1 = min(height, height - dy)
    if src_x0 < src_x1 and src_y0 < src_y1:
        dst_x0, dst_x1 = src_x0 + dx, src_x1 + dx
        dst_y0, dst_y1 = src_y0 + dy, src_y1 + dy
        patch = rgba[src_y0:src_y1, src_x0:src_x1]
        mask = patch[..., 3] > 0
        out_slice = out[dst_y0:dst_y1, dst_x0:dst_x1]
        out_slice[mask] = patch[mask]
    return out


def _pop_std_dev(values: Sequence[float]) -> float:
    if len(values) < 2:
        return 0.0
    arr = np.asarray(values, dtype=np.float64)
    return float(np.std(arr, ddof=0))


def compute_health_score(
    frames: Sequence[FrameData],
    bg_color: tuple[int, int, int] | None,
    *,
    use_cleaned: bool = True,
) -> dict[str, Any]:
    if not frames:
        return {
            "score": 0,
            "disclaimer": DISCLAIMER,
            "issues": [],
            "stats": {},
        }

    width, height = frames[0].width, frames[0].height
    shifted = [
        shift_frame_pixels(f.cleaned if use_cleaned else f.raw, f.offset_x if use_cleaned else 0,
                           f.offset_y if use_cleaned else 0)
        for f in frames
    ]
    anchors = [measure_frame_anchor(buf) for buf in shifted]

    # 1. Leftover background on edge pixels
    total_edge = 0
    bg_close_edge = 0
    bg_affected: list[int] = []
    bg_thresh_sq = 48.0 ** 2
    bg_arr = np.array(bg_color, dtype=np.float32) if bg_color is not None else None

    for fi, buf in enumerate(shifted):
        visible = buf[..., 3] > VISIBLE_ALPHA_THRESHOLD
        if not visible.any():
            continue
        padded_vis = np.pad(visible, 1, mode="constant", constant_values=False)
        edge_mask = visible & ~(
            padded_vis[1:-1, :-2] & padded_vis[1:-1, 2:] & padded_vis[:-2, 1:-1] & padded_vis[2:, 1:-1]
        )
        frame_edge = int(edge_mask.sum())
        frame_bg_close = 0
        if bg_arr is not None and frame_edge > 0:
            edge_rgb = buf[edge_mask, :3].astype(np.float32)
            dist_sq = ((edge_rgb - bg_arr) ** 2).sum(axis=-1)
            frame_bg_close = int((dist_sq <= bg_thresh_sq).sum())
        total_edge += frame_edge
        bg_close_edge += frame_bg_close
        if frame_edge > 0 and (frame_bg_close / frame_edge) >= 0.015:
            bg_affected.append(fi)

    leftover_bg_share = (bg_close_edge / total_edge) if total_edge > 0 else 0.0
    bg_penalty = min(30.0, leftover_bg_share * 300.0)

    # 2. Feet jitter (ignore in-air frames)
    grounded_indices = [i for i, (f, a) in enumerate(zip(frames, anchors)) if a is not None and not f.in_air]
    grounded_ys = [float(anchors[i]["foot_y"]) for i in grounded_indices]  # type: ignore[index]
    feet_std = _pop_std_dev(grounded_ys)
    feet_ratio = (feet_std / height) if height > 0 else 0.0
    feet_penalty = min(30.0, feet_ratio * 1000.0)
    feet_mean = float(np.mean(grounded_ys)) if grounded_ys else 0.0
    feet_affected = [i for i in grounded_indices if abs(anchors[i]["foot_y"] - feet_mean) > 1.5]  # type: ignore[index]

    # 3. Size changes (stddev of height / mean height)
    non_empty_indices = [i for i, a in enumerate(anchors) if a is not None]
    heights = [float(anchors[i]["height"]) for i in non_empty_indices]  # type: ignore[index]
    mean_height = float(np.mean(heights)) if heights else 0.0
    height_std = _pop_std_dev(heights)
    size_ratio = (height_std / mean_height) if mean_height > 0 else 0.0
    size_penalty = min(20.0, size_ratio * 200.0)
    size_affected = [
        i for i in non_empty_indices
        if mean_height > 0 and abs(anchors[i]["height"] - mean_height) / mean_height > 0.05  # type: ignore[index]
    ]

    # 4. Touches cell edge (5 each, max 10)
    edge_affected = [
        i for i, a in enumerate(anchors)
        if a is not None and (a["min_x"] == 0 or a["min_y"] == 0 or a["max_x"] == width - 1 or a["max_y"] == height - 1)
    ]
    edge_penalty = float(min(10, len(edge_affected) * 5))

    # 5. Near-duplicate neighbours (5 each, max 10)
    dup_pairs: list[list[int]] = []
    dup_frames: set[int] = set()
    for i in range(len(shifted) - 1):
        if anchors[i] is None or anchors[i + 1] is None:
            continue
        a, b = shifted[i], shifted[i + 1]
        sa = a[..., 3] > SOLID_ALPHA_THRESHOLD
        sb = b[..., 3] > SOLID_ALPHA_THRESHOLD
        union_mask = sa | sb
        union = int(union_mask.sum())
        inter_mask = sa & sb
        inter = int(inter_mask.sum())
        iou = (inter / union) if union > 0 else 0.0
        if inter > 0:
            diff = np.abs(a[inter_mask, :3].astype(np.float32) - b[inter_mask, :3].astype(np.float32))
            mean_rgb_diff = float(diff.mean())
        else:
            mean_rgb_diff = 255.0
        if iou >= 0.95 and mean_rgb_diff <= 12.0:
            dup_pairs.append([i, i + 1])
            dup_frames.add(i)
            dup_frames.add(i + 1)
    dup_penalty = float(min(10, len(dup_pairs) * 5))

    total_penalty = bg_penalty + feet_penalty + size_penalty + edge_penalty + dup_penalty
    score = max(0, min(100, _half_up_round(100.0 - total_penalty)))

    issues = [
        {
            "id": "leftover_background",
            "label": "Leftover background",
            "penalty": round(bg_penalty, 1),
            "max_penalty": 30,
            "detail": f"{leftover_bg_share * 100:.1f}% of edge pixels match the background colour",
            "affected_frames": bg_affected,
        },
        {
            "id": "feet_jitter",
            "label": "Feet jitter",
            "penalty": round(feet_penalty, 1),
            "max_penalty": 30,
            "detail": (
                "Need at least 2 grounded frames to measure jitter"
                if len(grounded_ys) < 2
                else f"Foot Y std-dev {feet_std:.1f} px ({feet_ratio * 100:.2f}% of cell height)"
            ),
            "affected_frames": feet_affected,
        },
        {
            "id": "size_changes",
            "label": "Size changes",
            "penalty": round(size_penalty, 1),
            "max_penalty": 20,
            "detail": f"Height std-dev {height_std:.1f} px across mean {mean_height:.1f} px",
            "affected_frames": size_affected,
        },
        {
            "id": "touches_edge",
            "label": "Touches cell edge",
            "penalty": int(edge_penalty),
            "max_penalty": 10,
            "detail": (
                "All frames have clean margins"
                if not edge_affected
                else f"{len(edge_affected)} frame(s) touch a cell border"
            ),
            "affected_frames": edge_affected,
        },
        {
            "id": "near_duplicates",
            "label": "Near-duplicate neighbours",
            "penalty": int(dup_penalty),
            "max_penalty": 10,
            "detail": (
                "No stuck neighbour frames detected"
                if not dup_pairs
                else f"{len(dup_pairs)} neighbour pair(s) look nearly identical"
            ),
            "affected_frames": sorted(dup_frames),
        },
    ]

    return {
        "score": score,
        "disclaimer": DISCLAIMER,
        "issues": issues,
        "stats": {
            "leftover_bg_share": round(leftover_bg_share, 6),
            "feet_jitter_ratio": round(feet_ratio, 6),
            "feet_std_dev_px": round(feet_std, 3),
            "size_change_ratio": round(size_ratio, 6),
            "height_std_dev_px": round(height_std, 3),
            "mean_height_px": round(mean_height, 3),
            "edge_touch_count": len(edge_affected),
            "near_duplicate_pairs": dup_pairs,
            "evaluated_ground_frames": len(grounded_ys),
        },
    }


def _pack_sheet(frames: Sequence[FrameData], cols: int, *, cleaned: bool) -> Image.Image:
    count = max(1, len(frames))
    safe_cols = max(1, min(cols, count))
    rows = math.ceil(count / safe_cols)
    fw, fh = frames[0].width, frames[0].height
    sheet = np.zeros((rows * fh, safe_cols * fw, 4), dtype=np.uint8)
    for i, frame in enumerate(frames):
        buf = shift_frame_pixels(frame.cleaned, frame.offset_x, frame.offset_y) if cleaned else frame.raw
        r, c = divmod(i, safe_cols)
        sheet[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw] = buf
    return Image.fromarray(sheet, "RGBA")


def _png_data_uri(image: Image.Image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def render_html_report(
    sheet_name: str,
    rows: int,
    cols: int,
    before: dict[str, Any],
    after: dict[str, Any],
    before_img: Image.Image,
    after_img: Image.Image,
) -> str:
    before_uri = _png_data_uri(before_img)
    after_uri = _png_data_uri(after_img)
    issue_rows = []
    for b_issue, a_issue in zip(before["issues"], after["issues"]):
        frames_text = ", ".join(f"#{i + 1}" for i in a_issue["affected_frames"]) or "None"
        issue_rows.append(
            f"<tr>"
            f"<td><strong>{html.escape(a_issue['label'])}</strong></td>"
            f"<td>-{b_issue['penalty']} / {b_issue['max_penalty']}</td>"
            f"<td>-{a_issue['penalty']} / {a_issue['max_penalty']}</td>"
            f"<td>{html.escape(frames_text)}</td>"
            f"<td>{html.escape(a_issue['detail'])}</td>"
            f"</tr>"
        )
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>SpriteDoctor Report — {html.escape(sheet_name)}</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 24px; }}
    .wrap {{ max-width: 1000px; margin: 0 auto; }}
    .card {{ background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 18px; margin-bottom: 18px; }}
    .scores {{ display: flex; gap: 16px; flex-wrap: wrap; align-items: baseline; }}
    .score-num {{ font-size: 2.2rem; font-weight: 800; }}
    .before {{ color: #fb7185; }}
    .after {{ color: #34d399; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }}
    .checker {{ background-color: #1e293b; background-image: linear-gradient(45deg, #283548 25%, transparent 25%), linear-gradient(-45deg, #283548 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #283548 75%), linear-gradient(-45deg, transparent 75%, #283548 75%); background-size: 16px 16px; background-position: 0 0, 0 8px, 8px -8px, -8px 0; border-radius: 10px; padding: 12px; text-align: center; }}
    img {{ image-rendering: pixelated; max-width: 100%; height: auto; }}
    table {{ width: 100%; border-collapse: collapse; font-size: 0.9rem; }}
    th, td {{ text-align: left; padding: 10px 8px; border-bottom: 1px solid #334155; }}
    th {{ color: #94a3b8; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.05em; }}
    .muted {{ color: #94a3b8; font-size: 0.85rem; }}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1 style="margin:0 0 6px;">SpriteDoctor Health Report</h1>
      <p class="muted" style="margin:0 0 12px;">Sheet: <code>{html.escape(sheet_name)}</code> ({rows} rows x {cols} cols) — {html.escape(DISCLAIMER)}</p>
      <div class="scores">
        <div>Before: <span class="score-num before">{before['score']}</span> / 100</div>
        <div style="font-size:1.4rem;color:#94a3b8;">&rarr;</div>
        <div>After: <span class="score-num after">{after['score']}</span> / 100</div>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <h2 style="margin-top:0;font-size:1rem;">Before (Raw)</h2>
        <div class="checker"><img src="{before_uri}" alt="Before sprite sheet" /></div>
      </div>
      <div class="card">
        <h2 style="margin-top:0;font-size:1rem;">After (Cleaned &amp; Feet-Aligned)</h2>
        <div class="checker"><img src="{after_uri}" alt="After sprite sheet" /></div>
      </div>
    </div>

    <div class="card">
      <h2 style="margin-top:0;font-size:1rem;">Penalty Breakdown</h2>
      <table>
        <thead>
          <tr><th>Check</th><th>Before</th><th>After</th><th>Affected Frames</th><th>Detail</th></tr>
        </thead>
        <tbody>
          {''.join(issue_rows)}
        </tbody>
      </table>
    </div>
  </div>
</body>
</html>
"""


def _parse_in_air(text: str | None, total_frames: int) -> set[int]:
    if not text or not text.strip():
        return set()
    indices: set[int] = set()
    for part in text.split(","):
        token = part.strip()
        if not token:
            continue
        try:
            idx = int(token)
        except ValueError:
            raise SpriteFixError(f"--in-air expects comma-separated 0-based frame indices; got {token!r}.") from None
        if not 0 <= idx < total_frames:
            raise SpriteFixError(f"--in-air frame index {idx} is out of range (0..{total_frames - 1}).")
        indices.add(idx)
    return indices


def analyse_and_fix(
    sheet_path: Path,
    rows: int,
    cols: int,
    *,
    in_air_text: str | None = None,
    bg_mode: str = "auto",
    tolerance: float = 36.0,
    remove_enclosed_gaps: bool = True,
    soften_edges: bool = False,
    remove_spill: bool = True,
    clean: bool = True,
) -> dict[str, Any]:
    if not sheet_path.is_file():
        raise SpriteFixError(f"Sprite sheet does not exist: {sheet_path}")
    image, info = forge_core.load_rgba(sheet_path)
    rgba = np.ascontiguousarray(np.asarray(image, dtype=np.uint8))

    native_alpha = has_real_transparency(rgba)
    sampled_corner = sample_corner_color(rgba)
    cell_w, cell_h, raw_slices = slice_sheet(rgba, rows, cols)
    in_air_set = _parse_in_air(in_air_text, len(raw_slices))

    frames: list[FrameData] = []
    for idx, raw in enumerate(raw_slices):
        if clean:
            cleaned, _, _ = clean_background(
                raw,
                mode=bg_mode,
                tolerance=tolerance,
                remove_enclosed_gaps=remove_enclosed_gaps,
                soften_edges=soften_edges,
                remove_spill=remove_spill,
                bg_color=sampled_corner,
            )
        else:
            cleaned = raw.copy()
        anchor = measure_frame_anchor(cleaned)
        frames.append(
            FrameData(
                index=idx,
                width=cell_w,
                height=cell_h,
                raw=raw,
                cleaned=cleaned,
                in_air=(idx in in_air_set),
                empty=(anchor is None),
            )
        )

    raw_bg_for_score = None if (native_alpha and bg_mode != "flood") else sampled_corner
    before_report = compute_health_score(frames, raw_bg_for_score, use_cleaned=False)

    if clean:
        offsets = compute_auto_alignment(frames)
        for frame, (ox, oy) in zip(frames, offsets):
            frame.offset_x = ox
            frame.offset_y = oy

    after_bg_for_score = None if (bg_mode == "keep" and native_alpha) else sampled_corner
    if not clean:
        after_bg_for_score = raw_bg_for_score
    after_report = compute_health_score(frames, after_bg_for_score, use_cleaned=True)

    return {
        "image_info": info,
        "rows": rows,
        "cols": cols,
        "cell_size": [cell_w, cell_h],
        "has_native_alpha": native_alpha,
        "sampled_corner_rgb": list(sampled_corner),
        "in_air_frames": sorted(in_air_set),
        "frames": frames,
        "before": before_report,
        "after": after_report,
    }


def _positive_int(text: str) -> int:
    try:
        value = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"invalid int value: {text!r}") from None
    if value < 1:
        raise argparse.ArgumentTypeError(f"must be >= 1, got {value}")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Check, clean, align, and score a sprite sheet (0-100 Sprite Health Score).",
    )
    parser.add_argument("--sheet", required=True, type=Path, help="Input sprite sheet PNG")
    parser.add_argument("--rows", required=True, type=_positive_int, help="Number of grid rows (>= 1)")
    parser.add_argument("--cols", required=True, type=_positive_int, help="Number of grid columns (>= 1)")
    parser.add_argument("--output-dir", required=True, type=Path, help="New output directory for report and sheets")
    parser.add_argument("--in-air", default=None, help="Comma-separated 0-based indices of in-air jump frames")
    parser.add_argument("--bg-mode", choices=("auto", "keep", "flood"), default="auto",
                        help="Background removal mode (default: auto)")
    parser.add_argument("--tolerance", type=float, default=36.0, help="Corner flood-fill RGB tolerance (default: 36)")
    parser.add_argument("--no-enclosed-gaps", action="store_true", help="Keep enclosed background-colored gaps")
    parser.add_argument("--soften-edges", action="store_true", help="Soften outer 1px alpha rim")
    parser.add_argument("--no-spill", action="store_true", help="Disable edge colour spill cleanup")
    parser.add_argument("--no-clean", action="store_true", help="Score raw sheet without cleaning or aligning")
    parser.add_argument("--fail-below", type=int, default=None,
                        help="Exit 4 (or 1 with --strict) if after score is below this threshold")
    parser.add_argument("--strict", action="store_true",
                        help="Publish nothing and exit 1 if --fail-below fails")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.rows < 1 or args.cols < 1:
        raise SpriteFixError("--rows and --cols must be >= 1.")
    if args.tolerance < 0:
        raise SpriteFixError("--tolerance must be >= 0.")

    result = analyse_and_fix(
        args.sheet,
        args.rows,
        args.cols,
        in_air_text=args.in_air,
        bg_mode=args.bg_mode,
        tolerance=args.tolerance,
        remove_enclosed_gaps=not args.no_enclosed_gaps,
        soften_edges=args.soften_edges,
        remove_spill=not args.no_spill,
        clean=not args.no_clean,
    )

    before_score = int(result["before"]["score"])
    after_score = int(result["after"]["score"])
    passed_gate = args.fail_below is None or after_score >= args.fail_below
    status = "pass" if passed_gate else "fail"

    if args.strict and not passed_gate:
        raise SpriteFixError(
            f"sprite health score {after_score} is below --fail-below {args.fail_below}; nothing was published"
        )

    before_img = _pack_sheet(result["frames"], args.cols, cleaned=False)
    after_img = _pack_sheet(result["frames"], args.cols, cleaned=True)
    html_text = render_html_report(
        args.sheet.name,
        args.rows,
        args.cols,
        result["before"],
        result["after"],
        before_img,
        after_img,
    )

    output_dir = Path(args.output_dir)
    with forge_core.staged_output(output_dir) as stage:
        before_path = stage / "before-sheet.png"
        after_path = stage / "after-sheet.png"
        report_html = stage / "report.html"
        report_json = stage / "health-report.json"

        forge_core.save_png(before_img, before_path)
        forge_core.save_png(after_img, after_path)
        report_html.write_text(html_text, encoding="utf-8")

        document = {
            "schema": SCHEMA,
            "tool": dict(TOOL),
            "status": status,
            "sheet": forge_core.file_ref(args.sheet, stage),
            "rows": args.rows,
            "cols": args.cols,
            "cell_size": result["cell_size"],
            "has_native_alpha": result["has_native_alpha"],
            "sampled_corner_rgb": result["sampled_corner_rgb"],
            "in_air_frames": result["in_air_frames"],
            "cleaned": not args.no_clean,
            "before": result["before"],
            "after": result["after"],
            "outputs": [
                forge_core.file_ref(before_path, stage),
                forge_core.file_ref(after_path, stage),
                forge_core.file_ref(report_html, stage),
            ],
        }
        forge_core.write_json(report_json, document)

    summary = {
        "status": status,
        "before_score": before_score,
        "after_score": after_score,
        "delta": after_score - before_score,
        "output": str(output_dir),
        "report_html": str(output_dir / "report.html"),
        "report_json": str(output_dir / "health-report.json"),
        "disclaimer": DISCLAIMER,
    }
    print(json.dumps(summary, ensure_ascii=True))
    return 0 if passed_gate else forge_core.EXIT_PUBLISHED_FAIL


if __name__ == "__main__":
    raise SystemExit(forge_core.run_cli(main))
