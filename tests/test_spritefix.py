"""Tests for skills/spritefix/scripts/health_score.py and TS-vs-Python parity."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
import pytest

from forge_testutils import REPO_ROOT, assert_cli_help, load_script, require_node, run_cli, script_path

SKILL = "spritefix"
SCRIPT = script_path(SKILL, "health_score")
hs = load_script(SKILL, "health_score")
SAMPLE_SHEET = REPO_ROOT / "web" / "public" / "samples" / "knight-messy-2x4.png"


def _make_test_sheet(
    path: Path,
    *,
    rows: int = 1,
    cols: int = 4,
    cell: int = 48,
    bg: tuple[int, int, int, int] = (255, 0, 255, 255),
    y_offsets: tuple[int, ...] = (0, 0, 0, 0),
    x_offsets: tuple[int, ...] = (0, 0, 0, 0),
    duplicate_last: bool = False,
) -> Path:
    img = Image.new("RGBA", (cols * cell, rows * cell), bg)
    draw = ImageDraw.Draw(img)
    for i in range(rows * cols):
        idx = i - 1 if (duplicate_last and i == rows * cols - 1) else i
        r, c = divmod(i, cols)
        ox = c * cell + 16 + x_offsets[idx % len(x_offsets)]
        oy = r * cell + 12 + y_offsets[idx % len(y_offsets)]
        draw.rectangle((ox, oy, ox + 14, oy + 26), fill=(60, 140, 220, 255), outline=(20, 20, 30, 255))
        arm_dy = (idx % 4) * 3
        draw.rectangle((ox + 14, oy + 6 + arm_dy, ox + 18, oy + 12 + arm_dy), fill=(220, 120, 80, 255))
    img.save(path)
    return path


def test_help_and_cli_conventions(tmp_path):
    assert_cli_help(SKILL, "health_score")

    existing = tmp_path / "existing"
    existing.mkdir()
    (existing / "keep.txt").write_text("ok", encoding="utf-8")
    sheet = _make_test_sheet(tmp_path / "sheet.png")
    res = run_cli([SCRIPT, "--sheet", sheet, "--rows", "1", "--cols", "4", "--output-dir", existing])
    assert res.returncode == 1
    assert res.stderr.startswith("error:") and "Traceback" not in res.stderr
    assert (existing / "keep.txt").read_text(encoding="utf-8") == "ok"

    bad_args = run_cli([SCRIPT, "--sheet", sheet, "--rows", "0", "--cols", "4", "--output-dir", tmp_path / "bad"])
    assert bad_args.returncode == 2

    missing = run_cli([SCRIPT, "--sheet", tmp_path / "nope.png", "--rows", "1", "--cols", "4",
                       "--output-dir", tmp_path / "miss"])
    assert missing.returncode == 1
    assert missing.stderr.startswith("error:") and "Traceback" not in missing.stderr


def test_scores_improves_sample_and_writes_html_report(tmp_path):
    assert SAMPLE_SHEET.is_file(), f"Missing sample sheet {SAMPLE_SHEET}"
    out = tmp_path / "sample-out"
    res = run_cli([SCRIPT, "--sheet", SAMPLE_SHEET, "--rows", "2", "--cols", "4", "--in-air", "5", "--output-dir", out])
    assert res.returncode == 0, res.stderr
    assert res.stdout.isascii()
    summary = json.loads(res.stdout)
    assert summary["status"] == "pass"
    assert summary["after_score"] > summary["before_score"]
    assert Path(summary["report_html"]).is_file()
    assert Path(summary["report_json"]).is_file()
    assert (out / "before-sheet.png").is_file()
    assert (out / "after-sheet.png").is_file()

    html_text = Path(summary["report_html"]).read_text(encoding="utf-8")
    assert "SpriteDoctor Health Report" in html_text
    assert "data:image/png;base64," in html_text
    assert "Rough guide only" in html_text


def test_fail_below_and_strict_exit_codes(tmp_path):
    sheet = _make_test_sheet(
        tmp_path / "messy.png",
        y_offsets=(0, 6, -5, 4),
        duplicate_last=True,
    )
    out = tmp_path / "fail-out"
    res = run_cli([SCRIPT, "--sheet", sheet, "--rows", "1", "--cols", "4", "--no-clean",
                   "--fail-below", "95", "--output-dir", out])
    assert res.returncode == 4, res.stderr
    summary = json.loads(res.stdout)
    assert summary["status"] == "fail"
    assert (out / "report.html").is_file()

    strict_out = tmp_path / "strict-out"
    strict_res = run_cli([SCRIPT, "--sheet", sheet, "--rows", "1", "--cols", "4", "--no-clean",
                          "--fail-below", "95", "--strict", "--output-dir", strict_out])
    assert strict_res.returncode == 1
    assert not strict_out.exists()


def test_in_air_frames_ignored_for_feet_jitter(tmp_path):
    sheet = _make_test_sheet(tmp_path / "jump.png", bg=(0, 0, 0, 0), y_offsets=(0, -10, 0, 0))
    no_air = hs.analyse_and_fix(sheet, 1, 4, clean=False)
    with_air = hs.analyse_and_fix(sheet, 1, 4, in_air_text="1", clean=False)
    feet_no_air = next(i for i in no_air["after"]["issues"] if i["id"] == "feet_jitter")
    feet_with_air = next(i for i in with_air["after"]["issues"] if i["id"] == "feet_jitter")
    assert feet_no_air["penalty"] > 0
    assert feet_with_air["penalty"] == 0


def test_install_skills_includes_spritefix(tmp_path):
    tool = REPO_ROOT / "tools" / "install_skills.py"
    dest = tmp_path / "installed-skills"
    res = run_cli([tool, "--apply", "--dest", dest, "--skills", "spritefix"])
    assert res.returncode == 0, res.stderr
    summary = json.loads(res.stdout)
    assert summary["skills"] == ["spritefix"]
    assert (dest / "spritefix" / "SKILL.md").is_file()
    assert (dest / "spritefix" / "scripts" / "health_score.py").is_file()
    assert (dest / "spritefix" / "scripts" / "forge_core.py").is_file()
    check = run_cli([tool, "--check", "--dest", dest, "--skills", "spritefix"])
    assert check.returncode == 0, check.stderr


@pytest.mark.node
def test_python_and_web_ts_scores_match_within_2_points(tmp_path):
    """Compare skills/spritefix/scripts/health_score.py against web/src/lib/sprite TypeScript scorer."""
    ts_module = REPO_ROOT / "web" / "node_modules" / "typescript" / "lib" / "typescript.js"
    if not ts_module.is_file():
        pytest.skip("web/node_modules/typescript not installed; run npm install in web/")
    node = require_node()

    sheets = [
        ("sample", SAMPLE_SHEET, 2, 4, "5"),
        ("jitter_dup", _make_test_sheet(tmp_path / "jitter.png", y_offsets=(0, 5, -4, 3), duplicate_last=True), 1, 4, ""),
        ("clean_alpha", _make_test_sheet(tmp_path / "alpha.png", bg=(0, 0, 0, 0), y_offsets=(0, 0, 0, 0)), 1, 4, ""),
    ]

    payload = []
    for name, path, rows, cols, in_air in sheets:
        py_res = hs.analyse_and_fix(path, rows, cols, in_air_text=in_air or None, clean=True)
        img = Image.open(path).convert("RGBA")
        arr = np.asarray(img, dtype=np.uint8)
        raw_bin = tmp_path / f"{name}.rgba"
        raw_bin.write_bytes(arr.tobytes())
        payload.append({
            "name": name,
            "width": img.width,
            "height": img.height,
            "rows": rows,
            "cols": cols,
            "inAir": [int(x) for x in in_air.split(",") if x],
            "rawPath": str(raw_bin),
            "pyBefore": py_res["before"]["score"],
            "pyAfter": py_res["after"]["score"],
        })

    compiled_dir = tmp_path / "ts_compiled"
    web_sprite_dir = REPO_ROOT / "web" / "src" / "lib" / "sprite"
    runner = tmp_path / "parity.mjs"
    runner.write_text(
        f"""
import fs from "node:fs";
import path from "node:path";
import {{ createRequire }} from "node:module";
import {{ pathToFileURL }} from "node:url";

const require = createRequire(import.meta.url);
const ts = require({json.dumps(str(ts_module))});

const srcDir = {json.dumps(str(web_sprite_dir))};
const outDir = {json.dumps(str(compiled_dir))};
fs.mkdirSync(outDir, {{ recursive: true }});

for (const name of ["types.ts", "grid.ts", "background.ts", "align.ts", "healthScore.ts"]) {{
  const source = fs.readFileSync(path.join(srcDir, name), "utf8");
  const transpiled = ts.transpileModule(source, {{
    compilerOptions: {{
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    }},
  }}).outputText;
  const fixedImports = transpiled.replace(/(from\\s+["'])(\\.\\/[^"']+)(["'])/g, "$1$2.mjs$3");
  fs.writeFileSync(path.join(outDir, name.replace(/\\.ts$/, ".mjs")), fixedImports, "utf8");
}}

const {{ sliceSheet }} = await import(pathToFileURL(path.join(outDir, "grid.mjs")).href);
const {{ cleanBackground, hasRealTransparency, sampleCornerColor }} = await import(pathToFileURL(path.join(outDir, "background.mjs")).href);
const {{ computeAutoAlignment, measureFrameAnchor }} = await import(pathToFileURL(path.join(outDir, "align.mjs")).href);
const {{ computeHealthScore }} = await import(pathToFileURL(path.join(outDir, "healthScore.mjs")).href);
const {{ DEFAULT_BG_OPTIONS }} = await import(pathToFileURL(path.join(outDir, "types.mjs")).href);

const cases = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const out = [];
for (const c of cases) {{
  const buf = new Uint8ClampedArray(fs.readFileSync(c.rawPath));
  const sheet = {{ width: c.width, height: c.height, data: buf }};
  const nativeAlpha = hasRealTransparency(buf);
  const corner = sampleCornerColor(sheet);
  const sliced = sliceSheet(sheet, c.rows, c.cols);
  const rawStates = sliced.frames.map((raw, i) => ({{
    id: String(i), sourceIndex: i, width: sliced.cellWidth, height: sliced.cellHeight,
    cleaned: raw, raw, offsetX: 0, offsetY: 0, inAir: c.inAir.includes(i),
    empty: measureFrameAnchor(raw, sliced.cellWidth, sliced.cellHeight) === null,
  }}));
  const rawBg = nativeAlpha ? null : corner;
  const tsBefore = computeHealthScore(rawStates, rawBg).score;

  const cleanedStates = sliced.frames.map((raw, i) => {{
    const cleaned = cleanBackground({{ width: sliced.cellWidth, height: sliced.cellHeight, data: raw }}, DEFAULT_BG_OPTIONS, corner).data;
    return {{
      id: String(i), sourceIndex: i, width: sliced.cellWidth, height: sliced.cellHeight,
      cleaned, raw, offsetX: 0, offsetY: 0, inAir: c.inAir.includes(i),
      empty: measureFrameAnchor(cleaned, sliced.cellWidth, sliced.cellHeight) === null,
    }};
  }});
  const offsets = computeAutoAlignment(cleanedStates);
  cleanedStates.forEach((f, i) => {{ f.offsetX = offsets[i].offsetX; f.offsetY = offsets[i].offsetY; }});
  const afterBg = nativeAlpha ? null : corner;
  const tsAfter = computeHealthScore(cleanedStates, afterBg).score;
  out.push({{ name: c.name, pyBefore: c.pyBefore, tsBefore, pyAfter: c.pyAfter, tsAfter }});
}}
console.log(JSON.stringify(out));
""",
        encoding="utf-8",
    )
    cases_json = tmp_path / "cases.json"
    cases_json.write_text(json.dumps(payload), encoding="utf-8")

    proc = subprocess.run(
        [node, str(runner), str(cases_json)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", check=False,
    )
    if proc.returncode != 0:
        pytest.fail(f"Node TS parity runner failed:\n{proc.stderr}\n{proc.stdout}")

    results = json.loads(proc.stdout)
    for row in results:
        assert abs(row["pyBefore"] - row["tsBefore"]) <= 2, row
        assert abs(row["pyAfter"] - row["tsAfter"]) <= 2, row
