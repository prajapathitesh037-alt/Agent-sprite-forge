import { describe, expect, it } from "vitest";
import {
  computeAutoAlignment,
  measureFrameAnchor,
  padFramesMargin,
  shiftFramePixels,
} from "@/lib/sprite";
import type { FrameState } from "@/lib/sprite";

function makeBoxFrame(
  w: number,
  h: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const o = (y * w + x) * 4;
      buf[o] = 200;
      buf[o + 1] = 100;
      buf[o + 2] = 50;
      buf[o + 3] = 255;
    }
  }
  return buf;
}

describe("feet anchor and whole-pixel alignment", () => {
  it("anchors Y at lowest opaque row and X at center of lowest 10%", () => {
    const w = 40;
    const h = 40;
    const buf = makeBoxFrame(w, h, 10, 10, 20, 29); // height 20, lowest row 29, X=10..20 (mid 15)
    // Add wide arms near the top (y=12..14, x=2..38) that must NOT affect feet X
    for (let y = 12; y <= 14; y++) {
      for (let x = 2; x <= 38; x++) {
        const o = (y * w + x) * 4;
        buf[o + 3] = 255;
      }
    }
    const anchor = measureFrameAnchor(buf, w, h);
    expect(anchor).not.toBeNull();
    expect(anchor!.footY).toBe(29);
    expect(anchor!.footX).toBe(15);
  });

  it("aligns grounded frames to shared ground Y while leaving in-air frames untouched vertically", () => {
    const f0: FrameState = {
      id: "0",
      sourceIndex: 0,
      width: 40,
      height: 40,
      cleaned: makeBoxFrame(40, 40, 10, 12, 18, 31),
      raw: new Uint8ClampedArray(40 * 40 * 4),
      offsetX: 0,
      offsetY: 0,
      inAir: false,
      empty: false,
    };
    const f1: FrameState = {
      ...f0,
      id: "1",
      sourceIndex: 1,
      cleaned: makeBoxFrame(40, 40, 14, 16, 22, 35),
    };
    const fJump: FrameState = {
      ...f0,
      id: "2",
      sourceIndex: 2,
      cleaned: makeBoxFrame(40, 40, 10, 4, 18, 20),
      offsetY: -3,
      inAir: true,
    };

    const offsets = computeAutoAlignment([f0, f1, fJump]);
    const shifted0 = shiftFramePixels(f0.cleaned, 40, 40, offsets[0].offsetX, offsets[0].offsetY);
    const shifted1 = shiftFramePixels(f1.cleaned, 40, 40, offsets[1].offsetX, offsets[1].offsetY);
    const a0 = measureFrameAnchor(shifted0, 40, 40)!;
    const a1 = measureFrameAnchor(shifted1, 40, 40)!;

    expect(a0.footY).toBe(a1.footY);
    expect(a0.footX).toBe(a1.footX);
    // In-air frame preserves its manual vertical offset
    expect(offsets[2].offsetY).toBe(-3);
  });

  it("moves pixels by exact integers without blurring and pads margins cleanly", () => {
    const buf = makeBoxFrame(16, 16, 4, 4, 7, 7);
    const shifted = shiftFramePixels(buf, 16, 16, 3, 2);
    expect(shifted[(6 * 16 + 7) * 4 + 3]).toBe(255);
    expect(shifted[(4 * 16 + 4) * 4 + 3]).toBe(0);

    const frame: FrameState = {
      id: "0",
      sourceIndex: 0,
      width: 16,
      height: 16,
      cleaned: buf,
      raw: buf,
      offsetX: 0,
      offsetY: 0,
      inAir: false,
      empty: false,
    };
    const padded = padFramesMargin([frame], 4);
    expect(padded[0].width).toBe(24);
    expect(padded[0].height).toBe(24);
    expect(padded[0].cleaned[(8 * 24 + 8) * 4 + 3]).toBe(255);
  });
});
