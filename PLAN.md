# SpriteDoctor Project Plan

> Built on top of [`0x0funky/agent-sprite-forge`](https://github.com/0x0funky/agent-sprite-forge) (MIT License).
> Phase 0 Deliverable — Understanding, Baseline, Risks, and Execution Plan.

---

## 1. Name Check: `SpriteDoctor`

- **npm:** No packages named `spritedoctor` or `sprite-doctor` were found on `npmjs.com`.
- **GitHub:** No prominent repositories matching `"SpriteDoctor"` or `"sprite-doctor"` were found in search.
- **Web / Domain Collision:** A live website at **`spritedoctor.com`** already exists with browser-based sprite utilities (Sprite Sheet Maker, Splitter, Video to Sprite Sheet, Frame Rate Checker, Green Screen Remover).
- **Recommendation:** Fine for personal/college development now, or we can consider an alternative name (e.g., `SpriteClinic`, `SpriteMender`, `SheetDoctor`, `SpriteTriage`) before Phase 4 public launch if you want zero brand confusion.

---

## 2. How Agent Sprite Forge Works

### Repository Layout
- `skills/` — Five self-contained agent skills (`generate2dsprite`, `video2dsprite`, `generate2dmap`, `generate2dmedia`, `codeart2d`). Skills **never import across skill folders**; they invoke sibling scripts via subprocess or carry vendored copies of shared modules.
- `shared/` + `shared/VENDORED.json` — Canonical shared Python modules (`forge_core.py`, `forge_matte.py`, `forge_av.py`, `forge_palette.py`, `forge_pixelgrid.py`, `forge_nav.py`, `forge_schema.py`, `forge_hibit.py`, `forge_index.py`) and JSON schemas (`shared/schemas/*.schema.json`).
  - Rule: Edit only inside `shared/`, then run `python tools/vendor_sync.py --write` and `python tools/vendor_sync.py --check`.
- `tools/` — Repo maintenance scripts:
  - `vendor_sync.py`: keeps all 43 vendored copies byte-identical to `shared/` (normalizing CRLF/LF).
  - `install_skills.py`: discovers every folder under `skills/` containing `SKILL.md` and installs/checks them for `claude`, `codex`, `grok`, or `agents` (Antigravity).
  - `check_links.py`: validates local Markdown/HTML links and `#anchors`.
- `tests/` — Pytest suite (`tests/test_*.py`), Node runtime tests (`tests/js/*.test.mjs`), provenance-tracked real fixtures (`tests/fixtures/real/`), and shared test utilities (`tests/forge_testutils.py`).
- `docs/` — User documentation (`tools.md`, `known-limitations.md`, `validation-*.md`, etc.).
- `src/` — Showcase media for the original author's games (we will **not** reuse this media).

### CLI & Output Conventions
Every skill tool follows strict conventions defined in `shared/forge_core.py`:
- Writes to a **brand-new** `--output-dir` (refuses existing directories; stages in a temp folder and publishes atomically).
- Prints **one JSON line** to `stdout` on success (ASCII-safe via `ascii_text` / `utf8_stdio`).
- Errors go to `stderr` starting with `error: ...` with **no traceback** (`FORGE_DEBUG=1` to inspect tracebacks):
  - Exit `0`: success (including QA `pass` or `warn`).
  - Exit `1`: runtime/input error (nothing usable published) or `--strict` failure.
  - Exit `2`: argparse usage error.
  - Exit `3`: missing media generation route (`no-route`).
  - Exit `4` (`EXIT_PUBLISHED_FAIL`): output published for diagnosis with QA status `fail`.

### What `skills/generate2dsprite/scripts/sheet_qc.py` Already Checks
To avoid duplicating existing work, here is what `sheet_qc.py` already implements:
1. **`spill` subcommand** (pre-slicing raw sheet check):
   - 8-connected components at `alpha > 127` (solid) and `alpha > 16` (visible edge).
   - `cross_cell_components` / `cross_cell_visible`: pixels crossing nominal cell boundaries (`rounded_grid_boxes`).
   - `sheet_edge`: art clipped by the outer image border.
   - `empty_cells`: expected cells with zero owned components.
   - `boundary_band` & `safe_frame`: pixels too close to cell borders.
   - `faint_specks`: low-alpha haze (`floor_px`) and detached faint islands via `forge_core.alpha_hygiene(..., mode="both")`.
   - `ownership_slice`: assigns each component to the cell containing most of its pixels and expands every frame's canvas uniformly with shared padding.
2. **`frames` subcommand** (post-slicing animation check):
   - `identity_head_ratio` & `identity_residual`: box-reduced template matching on the top `head_frac` (0.35) against median frame or master.
   - `near_duplicates`: pairs with best-shift silhouette IoU $\ge 0.95$ (within $\pm 3$ game px) and RGB histogram L1 $\le 0.15$.
   - `phase_coverage`: labels frames `flight` / `contact` / `narrow` / `mid` from ground clearance and bottom-18% stride width.
   - `leg_alternation`: checks whether NEAR vs FAR leg alternates across half-cycles (`i` vs `i + n/2`) using declared colors or auto-luminance (`OKLab L`).
   - `torso_drift` & `row_baseline`: horizontal trunk center range and per-row max ground Y difference.
   - `seam`: frame-to-frame `transition_mae` ranking over median step.

### What SpriteDoctor Adds (New Value)
- **Zero-install browser studio (`web/`):** Instant visual repair for messy AI sheets with no Python, CLI, or API key, running 100% locally in a Web Worker.
- **Interactive grid guessing + cut-line editor** (manual override always available).
- **Interactive chroma/background cleanup:** Keeps existing alpha or samples corners and flood-fills from borders with tolerance slider, enclosed gap cleanup, edge softening, color spill removal, and light/dark/checkerboard preview.
- **Interactive whole-pixel feet anchoring & manual overrides:** Feet Y = lowest opaque row, Feet X = center of lowest 10% of opaque pixels; "in the air" toggle so jump frames aren't pulled down; arrow-key 1px/10px nudging with undo/redo; zero resampling/blurring.
- **Animation & sheet studio:** Live preview (play/pause, FPS, loop, step, onion skin, ground line, before/after side-by-side) + frame reorder/duplicate/delete.
- **Unified 0–100 Sprite Health Score** (shared math between `web/` and `skills/spritefix/scripts/health_score.py`):
  - Leftover background penalty: `min(30, share * 300)`
  - Feet jitter penalty (ignoring in-air frames): `min(30, (stddev_foot_y / cell_height) * 1000)`
  - Size changes penalty: `min(20, (stddev_height / mean_height) * 200)`
  - Touches cell edge penalty: `5` per frame, max `10`
  - Near-duplicate neighbours penalty: `5` per pair, max `10`
  - Per-problem frame breakdown, "Fix" actions, and clear disclaimer that the score is a rough guide, not a judgement of art quality.
- **Instant engine-ready exports:** Cleaned PNG sheet, individual frames ZIP, animated GIF, Aseprite-style JSON + Phaser snippet, and Before/After/Score Share image/GIF.

---

## 3. Phase 0 Baseline Measurements

Environment setup in `.venv` (Python 3.13, `requirements-dev.txt` installed):
- Python packages: `numpy 2.6.0`, `Pillow 13.0.0`, `scipy 1.18.1`, `resvg-py 0.5.0`, `pytest 9.2.0`, `PyYAML 6.0.5`, `jsonschema 4.26.0`
- Node.js: `v24.18.0`
- `ffmpeg`: not installed on `PATH`

### Baseline Check Results
| Check | Command | Result |
|---|---|---|
| Vendor sync | `.venv\Scripts\python.exe tools/vendor_sync.py --check` | **PASS** — `43` copies in sync, `0` pending |
| Markdown links | `.venv\Scripts\python.exe tools/check_links.py` | **PASS** — `101` markdown files checked, `0` broken |
| Node JS tests | `node --test tests/js/forge-runtime.test.mjs tests/js/fx-verify.test.mjs tests/js/map-runtime.test.mjs` | **PASS** — `85` passed, `0` failed, `0` skipped |
| Full pytest suite | `.venv\Scripts\python.exe -m pytest -q` | **6 failed, 3713 passed, 126 skipped, 3 deselected, 394 subtests passed** (26m17s) |

### Explanation of the 6 Baseline Failures (Pre-Existing Environment / Sandbox Differences)
1. **3 Node reporter format failures** (`tests/test_fx_verify_js.py`, `tests/test_map_runtime_js.py`, `tests/test_runtime_js.py`):
   - All 85 underlying Node tests passed (`ℹ pass 85`, `ℹ fail 0`), but these Python wrappers assert `"# fail 0"` (Node 22 TAP output), whereas Node `v24.18.0` defaults to the spec reporter (`ℹ fail 0`) when `--test-reporter` is omitted.
2. **2 Windows sandbox hardlink permission failures** (`tests/test_compose_layered_preview.py::AliasAndOutputTests::test_repro_03_outputs_never_overwrite_inputs`, `tests/test_validate_parallax.py::ForkParallaxTests::test_cli_rejects_hardlink_report_alias`):
   - `os.link` / `Path.hardlink_to` raises `PermissionError: [WinError 5] Access is denied` in `%TEMP%` under the restricted environment.
3. **1 Windows sandbox ACL test failure** (`tests/test_cli_media.py::test_codex_run_folder_lets_the_cli_sandbox_read_the_references`):
   - Asserts `";BU)"` in temp folder DACL after `icacls`, which differs under the current sandboxed temp ACL.
4. **126 skipped tests**: mostly `@pytest.mark.ffmpeg` tests skipped because `ffmpeg` is not installed locally.

---

## 4. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **`git` is not installed / no `.git` repo yet** (downloaded via GitHub ZIP) | Cannot create per-phase branches/commits until Git is installed and initialized. | Install Git for Windows (or GitHub Desktop CLI), run `git init` and make an initial baseline commit before Phase 1 branch work. |
| **Web vs Python score parity ($\le 2$ points)** | Subtle differences in alpha thresholding, connected components, edge detection, or population vs sample `stddev` could cause >2 pt divergence between TS and Python. | Lock exact mathematical formulas, alpha threshold (`> 127` or configurable constant), population std dev (`ddof=0`), and test both implementations against identical synthetic and sample PNG sheets. |
| **Browser GIF & ZIP generation without server uploads** | Need lightweight, MIT/permissive client-side libraries and non-blocking execution for large sprite sheets. | Ask Hitesh for approval before adding `jszip` (MIT/GPLv3 dual) and `gifenc` (MIT) — or `omggif` (MIT) — and run heavy pixel + encoding loops in a Web Worker. |
| **Large sheets freezing UI / memory limits** | AI-generated sheets can be 2K–4K+ px; main-thread `getImageData` loops will lag or fail on phones. | Offload slicing, flood-fill, despill, scoring, and encoding to a dedicated Web Worker using `OffscreenCanvas` / `ImageData` transferables; reject oversized images (e.g. > 8192×8192 or > 50 MB) with friendly error messages. |
| **Near-duplicate detection performance in JS** | Full pairwise shifted IoU is $O(N^2 \cdot \text{shifts})$; slow on many frames. | Check **adjacent** (and wrap-around) neighbor pairs as specified (`near-duplicate neighbours`), and downsample/crop to union bounding box in the Worker. |
| **Original `src/` media restriction** | Must not reuse `src/` art or game assets. | Build clean synthetic/code-drawn sample sheets (e.g. using `codeart2d` or dedicated clean canvas-generated sample assets stored under `web/public/samples/`). |
| **`.venv` and `web/node_modules` clutter** | Could break `check_links.py` or `install_skills.py` if placed improperly. | Add `.venv/` and `web/node_modules/`, `web/out/`, `web/.next/` to `.gitignore` once Git is initialized. Keep `skills/spritefix/` clean with no extra artifacts. |

---

## 5. Phased Execution Plan

### Pre-Phase 1 Setup (Required for Rule 10)
- Ensure `git` is available, initialize the repo (`git init`), add `.venv/` to `.gitignore`, commit baseline + `PLAN.md`, then branch `phase-1-web-app`.

### Phase 1: Web App (`web/`)
- **Stack:** Next.js (App Router, `output: "export"` static site), TypeScript, Tailwind CSS.
- **Libraries to propose before installing (Rule 9):**
  - Client-side ZIP (e.g., `fflate` or `jszip` — MIT)
  - Client-side GIF encoder (e.g., `gifenc` — MIT)
  - Testing: `vitest` (MIT) + `@playwright/test` (Apache-2.0) for the E2E test.
- **Architecture:**
  - `web/src/lib/sprite/` — Pure TypeScript pixel algorithms (grid guesser, corner flood-fill + enclosed gap removal + edge soften + despill, whole-pixel feet anchor & nudge, 0–100 Health Score engine, Aseprite JSON + Phaser snippet generator). Shared between UI Worker and Vitest unit tests.
  - `web/src/workers/sprite.worker.ts` — Runs pixel processing, Health Score calculation, GIF/ZIP/Share-card rendering off the main thread.
  - `web/src/components/` — Single-screen workflow (Upload/Sample → Slice & Clean → Align & Preview → Health Score & Fix → Export), responsive layout, dark/light themes, full keyboard shortcuts (`Arrow` = 1px, `Shift+Arrow` = 10px, `Ctrl/Cmd+Z` / `Ctrl/Cmd+Y`, Space = play/pause).
  - Clean sample sprite sheet(s) generated purely for SpriteDoctor (no `src/` reuse).
- **Verification:** Vitest unit tests (slicing, background removal, alignment, scoring), Playwright E2E test (sample load → clean → export in <1 min, zero network uploads verified via request interception), `next build` static export check.

### Phase 2: Agent Skill (`skills/spritefix/`)
- Create `skills/spritefix/SKILL.md` (description < 1024 chars) and `skills/spritefix/scripts/health_score.py` (stdlib + `numpy`/`Pillow` only, reusing `shared/forge_core.py` via `VENDORED.json` + `vendor_sync.py` or standalone compliant conventions — never importing across skill folders).
- CLI contract: takes `--sheet`, `--rows`, `--cols`, `--output-dir` (new dir only, atomic staging, exit codes 0/1/2/4), outputs one JSON line + self-contained HTML before/after report.
- Cross-check parity test ensuring `health_score.py` and the TypeScript scorer agree within $\le 2$ points on identical test sheets.
- Verify `python tools/install_skills.py --check` / `--apply` works cleanly with `spritefix`.

### Phase 3: CI & Cross-Platform Trust (`.github/workflows/`)
- Python CI matrix: Windows, Ubuntu, macOS × Python 3.10 & 3.13, with `ffmpeg` and Node installed.
- Investigate and fix cross-platform / Node 24 test failures honestly without skipping/deleting tests.
- Web CI: lint, TypeScript `tsc --noEmit`, unit tests, static `next build`, and E2E check.

### Phase 4: Launch & Documentation
- Rewrite `README.md` in the exact requested order, clearly crediting `0x0funky/agent-sprite-forge` and listing Hitesh's new work; update `LICENSE` (`Copyright (c) 2026 Hitesh` added alongside original copyright, preserving `THIRD_PARTY_NOTICES.md`).
- Generate fresh demo GIF + before/after visuals from our own sample sprite.
- Add `CONTRIBUTING.md`, GitHub issue templates, and 5 "good first issue" drafts.
- Prepare honest Reddit & X launch drafts and deploy static site (only after Hitesh confirms hosting target and publishing).
