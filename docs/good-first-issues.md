# Good First Issues (Drafts)

Five beginner-friendly issues ready to publish on GitHub.

---

## 1. Add `--pad-margins N` flag to `skills/spritefix/scripts/health_score.py`
- **Area:** Python / `spritefix` skill
- **Difficulty:** Easy
- **Summary:** The web studio has a **Fix** button for `Touches cell edge` that pads every frame by 4 px (`padFramesMargin`), but the CLI currently only inspects margins without padding them.
- **Acceptance criteria:**
  - Add `--pad-margins <int>` (default `0`) to `health_score.py`.
  - Pad each frame equally on all 4 sides before alignment/scoring when `> 0`.
  - Add a unit test in [tests/test_spritefix.py](../tests/test_spritefix.py) verifying edge-touch penalty drops to `0`.

## 2. Add keyboard shortcut legend modal (`?`) in the web studio
- **Area:** React / Tailwind (`web/src/components/`)
- **Difficulty:** Easy
- **Summary:** Users can press `Arrow` (1 px nudge), `Shift+Arrow` (10 px), `Space` (play/pause), `[` / `]` (step frame), and `Ctrl/Cmd+Z` (undo), but new users may not notice them.
- **Acceptance criteria:**
  - Add a `?` button in the header that toggles a clean keyboard shortcut reference popover/modal.
  - Ensure `Escape` closes the modal and focus returns cleanly.

## 3. Remember theme (Dark/Light) and FPS preference in `localStorage`
- **Area:** Web UI (`web/src/components/SpriteDoctorApp.tsx`)
- **Difficulty:** Easy
- **Summary:** Reloading the browser resets theme and default FPS back to Dark / 10 FPS.
- **Acceptance criteria:**
  - Safely read/write `theme` and `fps` in `localStorage` inside `useEffect` (no SSR hydration mismatch).
  - Keep unit tests and static export passing.

## 4. Add "Flip Horizontal" preview toggle for facing-left checks
- **Area:** Web canvas (`web/src/components/StudioCanvas.tsx`)
- **Difficulty:** Medium
- **Summary:** Game makers often want to preview how a right-facing sprite looks when flipped left in-game without modifying pixels.
- **Acceptance criteria:**
  - Add a **Mirror Preview** toggle next to **Onion skin** and **Ground line**.
  - Flip the rendered preview canvas horizontally using crisp nearest-neighbor scaling.

## 5. Support dragging to reorder frames in the filmstrip
- **Area:** Web UI (`web/src/components/SpriteDoctorApp.tsx` & `StudioCanvas.tsx`)
- **Difficulty:** Medium
- **Summary:** Currently frames reorder via **Move <-** and **Move ->** buttons. Drag-and-drop or Shift-click swap makes reordering 12+ frame sheets faster.
- **Acceptance criteria:**
  - Keep existing **Move <-** / **Move ->** buttons for keyboard and mobile accessibility.
  - Route drag reorder through `commitFrameChange` so Undo/Redo and Health Score stay in sync.
