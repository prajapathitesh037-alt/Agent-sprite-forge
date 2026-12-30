# Contributing to SpriteDoctor

Thanks for wanting to help improve SpriteDoctor! First-time open-source contributors are especially welcome.

## Ways to Contribute

- **Bug reports & feature ideas:** Use the templates under `.github/ISSUE_TEMPLATE/`.
- **Good first issues:** Check [docs/good-first-issues.md](./docs/good-first-issues.md) for starter tasks across the web app, `spritefix` skill, and tests.
- **Code & docs improvements:** Fork the repository, work on a focused branch, and open a pull request.

## Local Setup

### 1. Python & Skills

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
python -m pip install -r requirements-dev.txt
```

Run checks:

```bash
python tools/vendor_sync.py --check
python tools/check_links.py
python -m pytest -q tests/test_spritefix.py tests/test_skill_packages.py tests/test_vendored_sync.py tests/test_install_skills.py
```

### 2. Web App (`web/`)

```bash
cd web
npm install
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Important Project Rules

1. **Shared modules (`shared/`):** Never edit vendored copies inside `skills/*/scripts/forge_*.py` directly. Edit the canonical file in `shared/`, then run:
   ```bash
   python tools/vendor_sync.py --write
   python tools/vendor_sync.py --check
   ```
2. **Skills isolation:** Skills under `skills/` must never import Python files from another skill folder.
3. **Whole-pixel alignment:** Never blur or resample pixel art when shifting frames in `web/src/lib/sprite/align.ts` or `skills/spritefix/scripts/health_score.py`.
4. **Score parity:** Any change to the 0–100 Sprite Health Score formula must be applied to both `web/src/lib/sprite/healthScore.ts` and `skills/spritefix/scripts/health_score.py` and pass `test_python_and_web_ts_scores_match_within_2_points`.
5. **Licensing & credits:** Keep existing copyright lines in `LICENSE` and all credits in `THIRD_PARTY_NOTICES.md` intact.
