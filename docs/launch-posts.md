# Launch Post Drafts

> Honest launch drafts for Reddit and X. Update `[LIVE_URL]` and `[REPO_URL]` after publishing.

---

## Reddit (`r/gamedev`, `r/indiedev`, `r/godot`)

**Title:** I built SpriteDoctor on top of Agent Sprite Forge to clean and feet-align messy AI sprite sheets in 100% client-side JS

**Body:**

Hey everyone! I'm Hitesh, a first-year CS student, and I built **SpriteDoctor** on top of the open-source MIT project [Agent Sprite Forge](https://github.com/0x0funky/agent-sprite-forge) by `0x0funky`.

AI-generated sprite sheets often come out with solid magenta/green backgrounds, enclosed background loops between legs, jittering feet, or frames touching cell borders. Agent Sprite Forge already had powerful Python CLI tools for sprite pipelines, so I built a fast browser workflow and a companion skill on top of it:

- **100% browser-based (no uploads, no API key):** Drag in a PNG (or click *Try a sample*). Everything runs locally in a Web Worker.
- **Slice & clean:** Guesses rows/cols with editable cut lines, preserves native alpha or runs corner-sampled border flood-fill + enclosed gap cleanup + colour spill removal.
- **Whole-pixel feet alignment:** Anchors grounded frames by their feet without blurring pixel art, lets you mark jump frames as *In the air*, and supports 1 px / 10 px arrow-key nudges with undo/redo.
- **0–100 Sprite Health Score:** Flags leftover background, feet jitter, size changes, edge touches, and near-duplicate neighbours with one-click fixes (just a technical checklist, not an art-quality judge).
- **Exports:** Cleaned PNG sheet, frames ZIP, animated GIF, Aseprite JSON + Phaser snippet, and a Before/After Share GIF.
- **CLI Skill (`skills/spritefix`):** Same scoring math in Python (`health_score.py`), generating one JSON line + an HTML before/after report.

Live app: https://spritedoctor-studio.netlify.app
Source (MIT): https://github.com/prajapathitesh037-alt/Agent-sprite-forge

Huge credit to `0x0funky` for Agent Sprite Forge—this stands directly on that codebase. Would love honest feedback on what breaks with your own sprite sheets!

---

## X (Twitter)

Built SpriteDoctor on top of @0x0funky's MIT-licensed Agent Sprite Forge!

Upload a messy AI sprite sheet -> clean backdrop, align feet in whole pixels (marking jump frames in-air), check a 0-100 Sprite Health Score, and export PNG/ZIP/GIF/Aseprite JSON.

100% in your browser, zero uploads, zero API keys.

Try it: https://spritedoctor-studio.netlify.app
Code: https://github.com/prajapathitesh037-alt/Agent-sprite-forge
