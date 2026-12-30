import { describe, expect, it } from "vitest";
import { computeGridBoxes, guessGrid, sliceSheet } from "@/lib/sprite";
import type { RgbaImage } from "@/lib/sprite";

function makeSheet(
  rows: number,
  cols: number,
  cellW: number,
  cellH: number,
  bg: [number, number, number, number] = [255, 0, 255, 255],
): RgbaImage {
  const width = cols * cellW;
  const height = rows * cellH;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = bg[3];
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW + 10;
      const y0 = r * cellH + 10;
      for (let y = y0; y < y0 + cellH - 20; y++) {
        for (let x = x0; x < x0 + cellW - 20; x++) {
          const o = (y * width + x) * 4;
          data[o] = 30 + c * 40;
          data[o + 1] = 120 + r * 40;
          data[o + 2] = 200;
          data[o + 3] = 255;
        }
      }
    }
  }
  return { width, height, data };
}

describe("grid guessing and slicing", () => {
  it("guesses a 2x4 opaque chroma sprite sheet accurately", () => {
    const sheet = makeSheet(2, 4, 64, 64);
    const guess = guessGrid(sheet);
    expect(guess.rows).toBe(2);
    expect(guess.cols).toBe(4);
    expect(guess.cellWidth).toBe(64);
    expect(guess.cellHeight).toBe(64);
  });

  it("guesses a 1x3 transparent sprite sheet accurately", () => {
    const sheet = makeSheet(1, 3, 48, 48, [0, 0, 0, 0]);
    const guess = guessGrid(sheet);
    expect(guess.rows).toBe(1);
    expect(guess.cols).toBe(3);
  });

  it("slices exact pixels without resampling and pads uneven grid cells uniformly", () => {
    const boxes = computeGridBoxes(101, 50, 1, 2);
    expect(boxes[0].x1 - boxes[0].x0).toBe(51);
    expect(boxes[1].x1 - boxes[1].x0).toBe(50);

    const sheet = makeSheet(2, 3, 32, 32);
    const sliced = sliceSheet(sheet, 2, 3);
    expect(sliced.frames).toHaveLength(6);
    expect(sliced.cellWidth).toBe(32);
    expect(sliced.cellHeight).toBe(32);

    // Cell (0, 2) had red channel = 30 + 2*40 = 110 at (12, 12)
    const frame2 = sliced.frames[2];
    const px = (12 * 32 + 12) * 4;
    expect(frame2[px]).toBe(110);
    expect(frame2[px + 3]).toBe(255);
  });
});
