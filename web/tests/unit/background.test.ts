import { describe, expect, it } from "vitest";
import { cleanBackground, DEFAULT_BG_OPTIONS, hasRealTransparency, sampleCornerColor } from "@/lib/sprite";

describe("background cleaning", () => {
  it("preserves existing transparency in auto mode", () => {
    const w = 16;
    const h = 16;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 4; y < 12; y++) {
      for (let x = 4; x < 12; x++) {
        const o = (y * w + x) * 4;
        data[o] = 255;
        data[o + 1] = 0;
        data[o + 2] = 255;
        data[o + 3] = 255;
      }
    }
    expect(hasRealTransparency(data)).toBe(true);
    const res = cleanBackground({ width: w, height: h, data }, DEFAULT_BG_OPTIONS);
    expect(res.usedFloodFill).toBe(false);
    expect(res.data[(6 * w + 6) * 4 + 3]).toBe(255);
  });

  it("border flood-fill removes backdrop without erasing same color inside character", () => {
    const w = 24;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);
    // Magenta backdrop
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 255;
      data[i * 4 + 1] = 0;
      data[i * 4 + 2] = 255;
      data[i * 4 + 3] = 255;
    }
    // Dark outline box from x=5..18, y=5..18
    for (let y = 5; y <= 18; y++) {
      for (let x = 5; x <= 18; x++) {
        const isBorder = x === 5 || x === 18 || y === 5 || y === 18;
        const o = (y * w + x) * 4;
        if (isBorder) {
          data[o] = 20;
          data[o + 1] = 20;
          data[o + 2] = 30;
          data[o + 3] = 255;
        } else {
          // Interior wears a teal shirt
          data[o] = 40;
          data[o + 1] = 160;
          data[o + 2] = 170;
          data[o + 3] = 255;
        }
      }
    }
    // A single magenta gem inside the shirt at (11, 11)
    const gem = (11 * w + 11) * 4;
    data[gem] = 255;
    data[gem + 1] = 0;
    data[gem + 2] = 255;
    data[gem + 3] = 255;

    expect(sampleCornerColor({ width: w, height: h, data })).toEqual([255, 0, 255]);

    const res = cleanBackground(
      { width: w, height: h, data },
      { ...DEFAULT_BG_OPTIONS, removeEnclosedGaps: false },
    );
    expect(res.usedFloodFill).toBe(true);
    // Corner cleared
    expect(res.data[3]).toBe(0);
    // Outline kept
    expect(res.data[(5 * w + 5) * 4 + 3]).toBe(255);
    // Single 1px gem kept when removeEnclosedGaps=false (and even with true since < 2px!)
    expect(res.data[gem + 3]).toBe(255);
  });

  it("removes enclosed background gaps >= 2px when removeEnclosedGaps is true", () => {
    const w = 20;
    const h = 20;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 0;
      data[i * 4 + 1] = 255;
      data[i * 4 + 2] = 0;
      data[i * 4 + 3] = 255;
    }
    // Black ring with 3x3 enclosed green hole
    for (let y = 5; y <= 13; y++) {
      for (let x = 5; x <= 13; x++) {
        if (x < 8 || x > 10 || y < 8 || y > 10) {
          const o = (y * w + x) * 4;
          data[o] = 10;
          data[o + 1] = 10;
          data[o + 2] = 10;
          data[o + 3] = 255;
        }
      }
    }
    const res = cleanBackground(
      { width: w, height: h, data },
      { ...DEFAULT_BG_OPTIONS, removeEnclosedGaps: true },
    );
    expect(res.data[(9 * w + 9) * 4 + 3]).toBe(0);
  });

  it("reduces background color spill along boundary pixels", () => {
    const w = 12;
    const h = 12;
    const data = new Uint8ClampedArray(w * h * 4);
    // Green bg around a 4x4 block with green-tinted fringe pixel
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 0;
      data[i * 4 + 1] = 255;
      data[i * 4 + 2] = 0;
      data[i * 4 + 3] = 255;
    }
    for (let y = 4; y < 8; y++) {
      for (let x = 4; x < 8; x++) {
        const o = (y * w + x) * 4;
        data[o] = 40;
        data[o + 1] = 180; // green spill
        data[o + 2] = 40;
        data[o + 3] = 255;
      }
    }
    const res = cleanBackground(
      { width: w, height: h, data },
      { ...DEFAULT_BG_OPTIONS, tolerance: 30, removeSpill: true, removeEnclosedGaps: false },
    );
    const edgePixel = (4 * w + 4) * 4;
    expect(res.data[edgePixel + 1]).toBeLessThan(180);
  });
});
