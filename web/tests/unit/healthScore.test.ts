import { describe, expect, it } from "vitest";
import {
  buildAnimatedGif,
  buildAsepriteJson,
  buildCleanedSheet,
  buildFramesZip,
  buildPhaserSnippet,
  buildShareGif,
  computeHealthScore,
} from "@/lib/sprite";
import type { FrameState } from "@/lib/sprite";

function solidFrame(
  id: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: [number, number, number] = [80, 160, 220],
  inAir = false,
): FrameState {
  const w = 40;
  const h = 40;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const o = (y * w + x) * 4;
      buf[o] = color[0];
      buf[o + 1] = color[1];
      buf[o + 2] = color[2];
      buf[o + 3] = 255;
    }
  }
  return {
    id,
    sourceIndex: Number(id),
    width: w,
    height: h,
    cleaned: buf,
    raw: buf,
    offsetX: 0,
    offsetY: 0,
    inAir,
    empty: false,
  };
}

describe("Sprite Health Score and exports", () => {
  it("scores clean, grounded, distinct, padded frames at 100", () => {
    const frames = [
      solidFrame("0", 12, 10, 26, 34, [60, 140, 220]),
      solidFrame("1", 8, 10, 30, 34, [60, 140, 220]),
      solidFrame("2", 14, 10, 24, 34, [60, 140, 220]),
    ];
    const report = computeHealthScore(frames, [255, 0, 255]);
    expect(report.score).toBe(100);
    expect(report.issues.every((i) => i.penalty === 0)).toBe(true);
  });

  it("ignores in-air frames for feet jitter and penalizes edge touches + duplicate neighbours", () => {
    const frames = [
      solidFrame("0", 12, 10, 26, 34),
      solidFrame("1", 12, 2, 26, 26, [80, 160, 220], true), // jump frame in air!
      solidFrame("2", 0, 10, 14, 34), // touches left edge
      solidFrame("3", 0, 10, 14, 34), // touches left edge + duplicate of frame 2
    ];
    const report = computeHealthScore(frames, null);
    const feet = report.issues.find((i) => i.id === "feet_jitter")!;
    const edge = report.issues.find((i) => i.id === "touches_edge")!;
    const dup = report.issues.find((i) => i.id === "near_duplicates")!;

    expect(feet.penalty).toBe(0);
    expect(edge.penalty).toBe(10);
    expect(dup.penalty).toBe(5);
    expect(report.score).toBe(85);
  });

  it("penalizes leftover background color on edge pixels", () => {
    const f0 = solidFrame("0", 10, 10, 28, 30, [250, 5, 250]); // edge pixels match magenta!
    const f1 = solidFrame("1", 12, 10, 26, 30, [250, 5, 250]);
    const report = computeHealthScore([f0, f1], [255, 0, 255]);
    const bg = report.issues.find((i) => i.id === "leftover_background")!;
    expect(bg.penalty).toBe(30);
  });

  it("exports valid PNG, ZIP, GIF, Aseprite JSON, Phaser snippet, and Share GIF", () => {
    const frames = [
      solidFrame("0", 12, 10, 26, 34),
      solidFrame("1", 10, 10, 28, 34),
    ];
    const report = computeHealthScore(frames, null);

    const sheet = buildCleanedSheet(frames, 2);
    expect(Array.from(sheet.sheetPng.slice(0, 4))).toEqual([137, 80, 78, 71]); // PNG magic

    const zip = buildFramesZip(frames);
    expect(Array.from(zip.slice(0, 2))).toEqual([80, 75]); // PK magic

    const gif = buildAnimatedGif(frames, 10);
    expect(String.fromCharCode(...gif.slice(0, 3))).toBe("GIF");

    const share = buildShareGif(frames, 10, report, report);
    expect(String.fromCharCode(...share.slice(0, 3))).toBe("GIF");

    const ase = JSON.parse(buildAsepriteJson(frames, 2, 10));
    expect(ase.frames).toHaveLength(2);
    expect(ase.meta.slices[0].name).toBe("anchor");

    const phaser = buildPhaserSnippet(10);
    expect(phaser).toContain("this.load.aseprite");
  });
});
