import { zipSync } from "fflate";
import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { measureFrameAnchor, shiftFramePixels } from "./align";
import { encodePngRgba } from "./pngEncode";
import type { FrameState, HealthReport } from "./types";

export interface SheetExportResult {
  sheetRgba: Uint8ClampedArray;
  sheetWidth: number;
  sheetHeight: number;
  sheetPng: Uint8Array;
  cols: number;
  rows: number;
}

/** Pack aligned frames into a clean sprite sheet grid and encode as PNG. */
export function buildCleanedSheet(frames: FrameState[], cols: number): SheetExportResult {
  const count = Math.max(1, frames.length);
  const safeCols = Math.max(1, Math.min(cols, count));
  const rows = Math.ceil(count / safeCols);
  const fw = frames[0]?.width ?? 1;
  const fh = frames[0]?.height ?? 1;
  const sheetWidth = safeCols * fw;
  const sheetHeight = rows * fh;
  const sheetRgba = new Uint8ClampedArray(sheetWidth * sheetHeight * 4);

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const shifted = shiftFramePixels(f.cleaned, f.width, f.height, f.offsetX, f.offsetY);
    const col = i % safeCols;
    const row = Math.floor(i / safeCols);
    const ox = col * fw;
    const oy = row * fh;
    for (let y = 0; y < fh; y++) {
      const srcOff = y * fw * 4;
      const dstOff = ((oy + y) * sheetWidth + ox) * 4;
      sheetRgba.set(shifted.subarray(srcOff, srcOff + fw * 4), dstOff);
    }
  }

  return {
    sheetRgba,
    sheetWidth,
    sheetHeight,
    sheetPng: encodePngRgba(sheetRgba, sheetWidth, sheetHeight),
    cols: safeCols,
    rows,
  };
}

/** Package each aligned frame as frame_000.png ... inside a ZIP archive. */
export function buildFramesZip(frames: FrameState[]): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const shifted = shiftFramePixels(f.cleaned, f.width, f.height, f.offsetX, f.offsetY);
    const name = `frame_${String(i).padStart(3, "0")}.png`;
    entries[name] = encodePngRgba(shifted, f.width, f.height);
  }
  return zipSync(entries);
}

/** Encode aligned frames into a looping animated GIF with transparent key index. */
export function buildAnimatedGif(
  frames: FrameState[],
  fps: number,
  backdropRgb: [number, number, number] | null = null,
): Uint8Array {
  const delayMs = Math.max(20, Math.round(1000 / Math.max(1, fps)));
  const fw = frames[0]?.width ?? 1;
  const fh = frames[0]?.height ?? 1;
  const gif = GIFEncoder();

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const shifted = shiftFramePixels(f.cleaned, f.width, f.height, f.offsetX, f.offsetY);
    const composite = new Uint8Array(fw * fh * 4);

    if (backdropRgb) {
      const [br, bg, bb] = backdropRgb;
      for (let p = 0; p < fw * fh; p++) {
        const o = p * 4;
        const a = shifted[o + 3] / 255;
        composite[o] = Math.round(shifted[o] * a + br * (1 - a));
        composite[o + 1] = Math.round(shifted[o + 1] * a + bg * (1 - a));
        composite[o + 2] = Math.round(shifted[o + 2] * a + bb * (1 - a));
        composite[o + 3] = 255;
      }
      const palette = quantize(composite, 256);
      const indexed = applyPalette(composite, palette);
      gif.writeFrame(indexed, fw, fh, { palette, delay: delayMs, repeat: 0 });
    } else {
      // Reserve transparent color in RGBA quantization
      for (let p = 0; p < fw * fh; p++) {
        const o = p * 4;
        if (shifted[o + 3] < 128) {
          composite[o] = 0;
          composite[o + 1] = 0;
          composite[o + 2] = 0;
          composite[o + 3] = 0;
        } else {
          composite[o] = shifted[o];
          composite[o + 1] = shifted[o + 1];
          composite[o + 2] = shifted[o + 2];
          composite[o + 3] = 255;
        }
      }
      const palette = quantize(composite, 256, { format: "rgba4444", oneBitAlpha: true });
      const indexed = applyPalette(composite, palette, "rgba4444");
      const transparentIndex = palette.findIndex((c) => (c[3] ?? 255) < 128);
      gif.writeFrame(indexed, fw, fh, {
        palette,
        delay: delayMs,
        repeat: 0,
        transparent: transparentIndex >= 0,
        transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
        dispose: 2,
      });
    }
  }

  gif.finish();
  return gif.bytes();
}

/** Generate an Aseprite-compatible JSON hash/array atlas for the exported sheet. */
export function buildAsepriteJson(
  frames: FrameState[],
  cols: number,
  fps: number,
  imageName = "spritedoctor-sheet.png",
  clipName = "animation",
): string {
  const safeCols = Math.max(1, Math.min(cols, Math.max(1, frames.length)));
  const rows = Math.ceil(Math.max(1, frames.length) / safeCols);
  const fw = frames[0]?.width ?? 1;
  const fh = frames[0]?.height ?? 1;
  const duration = Math.max(1, Math.round(1000 / Math.max(1, fps)));

  // Compute shared anchor from median grounded frame
  let anchorX = Math.floor(fw / 2);
  let anchorY = Math.round(fh * 0.9);
  for (const f of frames) {
    if (f.inAir) continue;
    const shifted = shiftFramePixels(f.cleaned, f.width, f.height, f.offsetX, f.offsetY);
    const a = measureFrameAnchor(shifted, fw, fh);
    if (a) {
      anchorX = a.footX;
      anchorY = a.footY;
      break;
    }
  }

  const frameEntries = frames.map((_f, i) => {
    const col = i % safeCols;
    const row = Math.floor(i / safeCols);
    return {
      filename: `${clipName}_${i}.png`,
      frame: { x: col * fw, y: row * fh, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
      duration,
    };
  });

  const payload = {
    frames: frameEntries,
    meta: {
      app: "SpriteDoctor",
      version: "0.1.0",
      image: imageName,
      format: "RGBA8888",
      size: { w: safeCols * fw, h: rows * fh },
      scale: "1",
      frameTags: [
        {
          name: clipName,
          from: 0,
          to: Math.max(0, frames.length - 1),
          direction: "forward",
        },
      ],
      slices: [
        {
          name: "anchor",
          color: "#00bcd4ff",
          keys: [
            {
              frame: 0,
              bounds: { x: 0, y: 0, w: fw, h: fh },
              pivot: { x: anchorX, y: anchorY },
            },
          ],
        },
      ],
    },
  };

  return JSON.stringify(payload, null, 2);
}

/** Generate a minimal Phaser 3 snippet that loads the Aseprite JSON + PNG sheet. */
export function buildPhaserSnippet(
  fps: number,
  imageName = "spritedoctor-sheet.png",
  jsonName = "spritedoctor-sheet.json",
  clipName = "animation",
): string {
  return `// Phaser 3: load and play your cleaned SpriteDoctor sheet
function preload() {
  this.load.aseprite("hero", "${imageName}", "${jsonName}");
}

function create() {
  this.anims.createFromAseprite("hero");
  const sprite = this.add.sprite(400, 300, "hero");
  sprite.play({ key: "${clipName}", frameRate: ${fps}, repeat: -1 });
}`;
}

/**
 * Tiny 5x7 bitmap font digits + uppercase letters for rendering crisp pixel text
 * inside the Before / After / Score Share GIF without DOM Canvas dependencies.
 */
const FONT_3X5: Record<string, number[]> = {
  "0": [0b111, 0b101, 0b101, 0b101, 0b111],
  "1": [0b010, 0b110, 0b010, 0b010, 0b111],
  "2": [0b111, 0b001, 0b111, 0b100, 0b111],
  "3": [0b111, 0b001, 0b111, 0b001, 0b111],
  "4": [0b101, 0b101, 0b111, 0b001, 0b001],
  "5": [0b111, 0b100, 0b111, 0b001, 0b111],
  "6": [0b111, 0b100, 0b111, 0b101, 0b111],
  "7": [0b111, 0b001, 0b001, 0b001, 0b001],
  "8": [0b111, 0b101, 0b111, 0b101, 0b111],
  "9": [0b111, 0b101, 0b111, 0b001, 0b111],
  "/": [0b001, 0b001, 0b010, 0b100, 0b100],
  "-": [0b000, 0b000, 0b111, 0b000, 0b000],
  ">": [0b100, 0b010, 0b001, 0b010, 0b100],
  ":": [0b000, 0b010, 0b000, 0b010, 0b000],
  " ": [0b000, 0b000, 0b000, 0b000, 0b000],
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b111, 0b100, 0b100, 0b100, 0b111],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  F: [0b111, 0b100, 0b110, 0b100, 0b100],
  G: [0b111, 0b100, 0b101, 0b101, 0b111],
  H: [0b101, 0b101, 0b111, 0b101, 0b101],
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  L: [0b100, 0b100, 0b100, 0b100, 0b111],
  M: [0b101, 0b111, 0b101, 0b101, 0b101],
  N: [0b101, 0b111, 0b111, 0b101, 0b101],
  O: [0b111, 0b101, 0b101, 0b101, 0b111],
  P: [0b111, 0b101, 0b111, 0b100, 0b100],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  S: [0b111, 0b100, 0b111, 0b001, 0b111],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  U: [0b101, 0b101, 0b101, 0b101, 0b111],
  V: [0b101, 0b101, 0b101, 0b101, 0b010],
  W: [0b101, 0b101, 0b101, 0b111, 0b101],
  Y: [0b101, 0b101, 0b010, 0b010, 0b010],
};

function drawBitmapText(
  buf: Uint8ClampedArray,
  bufW: number,
  bufH: number,
  text: string,
  x0: number,
  y0: number,
  scale: number,
  color: [number, number, number],
) {
  let cursor = x0;
  const upper = text.toUpperCase();
  for (const ch of upper) {
    const glyph = FONT_3X5[ch] ?? FONT_3X5[" "];
    for (let row = 0; row < 5; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 3; col++) {
        if ((bits >> (2 - col)) & 1) {
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const px = cursor + col * scale + sx;
              const py = y0 + row * scale + sy;
              if (px >= 0 && px < bufW && py >= 0 && py < bufH) {
                const o = (py * bufW + px) * 4;
                buf[o] = color[0];
                buf[o + 1] = color[1];
                buf[o + 2] = color[2];
                buf[o + 3] = 255;
              }
            }
          }
        }
      }
    }
    cursor += 4 * scale;
  }
}

/**
 * Build an animated Share GIF showing Before (raw) vs After (cleaned + aligned)
 * side by side, along with Before -> After Health Scores.
 */
export function buildShareGif(
  frames: FrameState[],
  fps: number,
  beforeReport: HealthReport,
  afterReport: HealthReport,
): Uint8Array {
  const fw = frames[0]?.width ?? 64;
  const fh = frames[0]?.height ?? 64;
  const scale = Math.max(1, Math.min(3, Math.floor(160 / Math.max(fw, fh))));
  const panelW = fw * scale;
  const panelH = fh * scale;
  const pad = 16;
  const headerH = 38;
  const footerH = 28;
  const outW = pad * 3 + panelW * 2;
  const outH = headerH + panelH + footerH + pad;
  const delayMs = Math.max(20, Math.round(1000 / Math.max(1, fps)));
  const gif = GIFEncoder();

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const afterBuf = shiftFramePixels(f.cleaned, f.width, f.height, f.offsetX, f.offsetY);
    const canvas = new Uint8ClampedArray(outW * outH * 4);

    // Dark slate background
    for (let p = 0; p < outW * outH; p++) {
      const o = p * 4;
      canvas[o] = 17;
      canvas[o + 1] = 24;
      canvas[o + 2] = 39;
      canvas[o + 3] = 255;
    }

    drawBitmapText(canvas, outW, outH, "SPRITEDOCTOR", pad, 10, 2, [248, 250, 252]);
    drawBitmapText(
      canvas,
      outW,
      outH,
      `SCORE ${beforeReport.score} -> ${afterReport.score}/100`,
      pad,
      headerH + panelH + 8,
      2,
      [74, 222, 128],
    );
    drawBitmapText(canvas, outW, outH, "BEFORE", pad, 24, 2, [248, 113, 113]);
    drawBitmapText(canvas, outW, outH, "AFTER", pad * 2 + panelW, 24, 2, [56, 189, 248]);

    const drawPanel = (src: Uint8ClampedArray, px0: number, py0: number) => {
      for (let y = 0; y < panelH; y++) {
        const sy = Math.floor(y / scale);
        for (let x = 0; x < panelW; x++) {
          const sx = Math.floor(x / scale);
          const checker = ((Math.floor(x / 8) + Math.floor(y / 8)) & 1) === 0 ? 45 : 62;
          const so = (sy * fw + sx) * 4;
          const a = src[so + 3] / 255;
          const doff = ((py0 + y) * outW + (px0 + x)) * 4;
          canvas[doff] = Math.round(src[so] * a + checker * (1 - a));
          canvas[doff + 1] = Math.round(src[so + 1] * a + checker * (1 - a));
          canvas[doff + 2] = Math.round(src[so + 2] * a + checker * (1 - a));
          canvas[doff + 3] = 255;
        }
      }
    };

    drawPanel(f.raw, pad, headerH);
    drawPanel(afterBuf, pad * 2 + panelW, headerH);

    const palette = quantize(canvas, 256);
    const indexed = applyPalette(canvas, palette);
    gif.writeFrame(indexed, outW, outH, { palette, delay: delayMs, repeat: 0 });
  }

  gif.finish();
  return gif.bytes();
}
