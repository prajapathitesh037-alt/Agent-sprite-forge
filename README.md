# SpriteDoctor

**Turn messy AI-made sprite sheets into clean, feet-aligned, game-engine-ready animations in under one minute — 100% in your browser, with no API key, no sign-up, and no server upload.**

---

## Demo

![SpriteDoctor animated before and after demo](./assets/spritedoctor-demo.gif)

- **Walkthrough Video (WebM):** [Watch the 4-step browser walkthrough](./assets/spritedoctor-walkthrough.webm)

---

## Live App

- **Live on Netlify:** [https://spritedoctor-studio.netlify.app](https://spritedoctor-studio.netlify.app)
- **Repository:** [https://github.com/prajapathitesh037-alt/Agent-sprite-forge](https://github.com/prajapathitesh037-alt/Agent-sprite-forge)
- **Run locally:**

```bash
cd web
npm install
npm run dev
```

---

## 3-Step Quickstart

1. **Upload or pick a sample sheet:** Drag and drop any PNG sprite sheet (or try one of the 3 built-in samples: Knight Run `2x4`, Slime Bounce `1x4`, or Cyber Bot Slash `2x3`). SpriteDoctor auto-guesses rows and columns and draws interactive cut lines.
2. **Clean & align in whole pixels:** Sampled corner flood-fill removes opaque backdrops (or preserves existing alpha), punches out enclosed gaps and colour spill, and anchors grounded frames by their feet while leaving **In the air** jump frames untouched.
3. **Export for your engine:** Download a cleaned PNG sheet, separate frame PNGs in a ZIP, an animated GIF, Aseprite-style JSON (with a copyable Phaser 3 snippet), or a Before/After Share GIF.

---

## Before & After Gallery

| Sample | Animated Preview | Sprite Sheet Comparison |
|---|---|---|
| **Knight Run & Jump (`2x4`)**<br/>Noisy magenta backdrop, enclosed arm loop, jittering feet, jump frame (`55 -> 92/100`) | ![Knight before and after](./assets/spritedoctor-demo.gif) | ![Knight sheet before and after](./assets/spritedoctor-before-after.png) |
| **Slime Bounce (`1x4`)**<br/>Native transparency preserved, horizontal centring + airborne hop (`57 -> 83/100`) | ![Slime before and after](./assets/slime-demo.gif) | ![Slime sheet before and after](./assets/slime-before-after.png) |
| **Cyber Bot Slash (`2x3`)**<br/>Green-screen chroma + spill cleanup, enclosed gap removal, locked ground (`60 -> 100/100`) | ![Bot before and after](./assets/bot-demo.gif) | ![Bot sheet before and after](./assets/bot-before-after.png) |

---

## What I Added

SpriteDoctor is built on top of [**Agent Sprite Forge**](https://github.com/0x0funky/agent-sprite-forge) by **0x0funky** (MIT License). All original sprite, map, video, and code-art skills and docs from Agent Sprite Forge remain intact; here is what is new in SpriteDoctor:

- **Client-Side Web App (`web/`):** Static Next.js + TypeScript + Tailwind CSS studio running all slicing, background cleanup, whole-pixel alignment, scoring, and GIF/ZIP/PNG/Aseprite encoding inside a Web Worker with zero server uploads.
- **0–100 Sprite Health Score:** Measures leftover background, feet jitter (ignoring in-air frames), size changes, cell-edge clipping, and near-duplicate neighbours—with affected frame links and one-click **Fix** buttons.
- **`spritefix` Agent Skill (`skills/spritefix/`):** Standalone CLI tool (`scripts/health_score.py`) with no API key required that applies the same scoring rules (verified within 2 points of the web app) and outputs one JSON line plus a self-contained HTML before/after report.
- **Cross-Platform CI & Deploy Config (`.github/workflows/`, `netlify.toml`):** Multi-OS Python matrix (Windows, Ubuntu, macOS × Python 3.10 & 3.13 with `ffmpeg` and Node), Node 24 TAP reporter fixes, Web CI (`lint`, `typecheck`, Vitest, `next build`, Playwright E2E), and static Netlify deployment config.

*(Original Agent Sprite Forge showcase media under `src/` is not used for SpriteDoctor demos; all SpriteDoctor samples, GIFs, and walkthrough video are newly generated.)*

---

## How to Install the Skills

Install the Python dependencies and link all skills (including `spritefix` and the original Agent Sprite Forge skills) to your coding agent:

```bash
python -m pip install -r requirements.txt
python tools/install_skills.py --apply --host codex    # Claude: --host claude | Grok: --host grok | Antigravity: --host agents
```

To check a sprite sheet directly from the terminal without an API key:

```bash
python skills/spritefix/scripts/health_score.py --sheet web/public/samples/knight-messy-2x4.png --rows 2 --cols 4 --in-air 5 --output-dir outputs/knight-check
```

See [docs/tools.md](./docs/tools.md) and [skills/spritefix/SKILL.md](./skills/spritefix/SKILL.md) for full details.

---

## Limitations

- **Rough score guide:** The 0–100 Sprite Health Score measures technical alignment and cleanup only—it cannot judge character anatomy, hand/face quality, or animation appeal.
- **PNG inputs:** The web studio accepts PNG files up to 50 MB and 8192×8192 px. Very messy AI sheets with overlapping cells or shifting character proportions may still need manual grid tweaks or frame deletions.
- **Inherited engine & pipeline notes:** See [docs/known-limitations.md](./docs/known-limitations.md) for full upstream notes on Agent Sprite Forge's skills, Godot/Tiled/LDtk exports, and media providers.
- **Name note:** A separate web utility exists at `spritedoctor.com`; this open-source project and skill suite is independent and built on Agent Sprite Forge.

---

## Credits

- **Upstream Foundation:** [Agent Sprite Forge](https://github.com/0x0funky/agent-sprite-forge) by **0x0funky** (MIT License).
- **Third-Party Notices:** See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for upstream optional third-party tool credits (such as `pixelfx`, Sprite Fusion VFX by Hugo Duprez, and Hollow Crown by rehan-remade).
- **Web App Libraries:** Next.js, React, Tailwind CSS, `fflate` (MIT), and `gifenc` (MIT).

---

## Licence

MIT License — see [LICENSE](./LICENSE) (`Copyright (c) 2026 0x0funky` and `Copyright (c) 2026 Hitesh`).
