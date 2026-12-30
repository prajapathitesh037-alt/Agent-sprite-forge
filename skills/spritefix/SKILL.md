---
name: spritefix
description: Check, clean, feet-align, and score any 2D sprite sheet (0-100 Sprite Health Score) with zero API keys. Slices by rows and columns, detects leftover background, feet jitter (ignoring in-air frames), size drift, cell-edge clipping, and near-duplicate neighbours, and writes a single JSON line plus a self-contained HTML before/after report. Use whenever the user asks to check, diagnose, score, or fix a sprite sheet locally.
---

# SpriteFix (SpriteDoctor CLI Skill)

Diagnose, clean, and align a 2D sprite sheet locally with no API key required.

## Use when

- The user asks to check, score, or inspect a sprite sheet ("check this sprite sheet", "score this sheet", "fix feet jitter / background").
- You need a fast 0-100 Sprite Health Score and a visual HTML before/after report.

## Command

Run from the project root as a single line (`<skill-dir>` is this skill's directory):

```text
python "<skill-dir>/scripts/health_score.py" --sheet <sheet.png> --rows R --cols C --output-dir <new-dir>
```

Optional flags:

- `--in-air 4,5`: 0-based frame indices for jump/airborne frames (excluded from feet jitter and ground pull).
- `--bg-mode auto|keep|flood`: background handling (`auto` keeps real alpha or flood-fills from borders).
- `--tolerance 36`: RGB distance threshold for border flood-fill (default `36`).
- `--no-enclosed-gaps`, `--no-spill`, `--soften-edges`: tune background cleanup.
- `--no-clean`: score the raw input sheet only without applying cleanup or alignment.
- `--fail-below N`: exit `4` (`fail` status, report still published) if the final score is below `N`; add `--strict` to exit `1` and publish nothing on failure.

## Output & Exit Codes

- Prints **one JSON line** to `stdout` (`status`, `before_score`, `after_score`, `delta`, `output`, `report_html`, `report_json`, `disclaimer`).
- Writes `report.html` (self-contained before/after report), `health-report.json`, `before-sheet.png`, and `after-sheet.png` into a brand-new `--output-dir` (refuses existing folders).
- Exit `0` on success, `1` on input/runtime error (`error: ...` on `stderr`, no traceback), `2` on invalid CLI arguments, `4` when published with status `fail` (`--fail-below`).

## Score Rules (0-100 Rough Guide)

Starts at `100` and subtracts:
1. **Leftover background:** `min(30, share * 300)` (edge pixels close to background colour).
2. **Feet jitter:** `min(30, (stddev(footY) / cellHeight) * 1000)` (grounded frames only).
3. **Size changes:** `min(20, (stddev(height) / mean(height)) * 200)`.
4. **Touches cell edge:** `5` per frame touching any cell border (max `10`).
5. **Near-duplicate neighbours:** `5` per adjacent near-identical pair (max `10`).

The score is a rough guide to technical cleanup and alignment, not a judgement of art quality.
