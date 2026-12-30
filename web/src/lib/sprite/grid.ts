import type { GridGuess, RgbaImage } from "./types";

/** Half-up integer boundary matching forge_core.rounded_grid_boxes. */
export function roundedBoundary(index: number, count: number, total: number): number {
  return Math.floor((index * total) / count + 0.5);
}

export interface CellBox {
  index: number;
  row: number;
  col: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function computeGridBoxes(
  width: number,
  height: number,
  rows: number,
  cols: number,
): CellBox[] {
  const safeRows = Math.max(1, Math.floor(rows));
  const safeCols = Math.max(1, Math.floor(cols));
  const boxes: CellBox[] = [];
  for (let r = 0; r < safeRows; r++) {
    const y0 = roundedBoundary(r, safeRows, height);
    const y1 = roundedBoundary(r + 1, safeRows, height);
    for (let c = 0; c < safeCols; c++) {
      const x0 = roundedBoundary(c, safeCols, width);
      const x1 = roundedBoundary(c + 1, safeCols, width);
      boxes.push({
        index: r * safeCols + c,
        row: r,
        col: c,
        x0,
        y0,
        x1,
        y1,
      });
    }
  }
  return boxes;
}

function sampleCornerRgb(image: RgbaImage): [number, number, number] {
  const { width, height, data } = image;
  const patch = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 8)));
  const corners: [number, number][] = [
    [0, 0],
    [Math.max(0, width - patch), 0],
    [0, Math.max(0, height - patch)],
    [Math.max(0, width - patch), Math.max(0, height - patch)],
  ];
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (const [cx, cy] of corners) {
    for (let dy = 0; dy < patch; dy++) {
      for (let dx = 0; dx < patch; dx++) {
        const idx = ((cy + dy) * width + (cx + dx)) * 4;
        rs.push(data[idx]);
        gs.push(data[idx + 1]);
        bs.push(data[idx + 2]);
      }
    }
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

function buildForegroundMask(image: RgbaImage): Uint8Array {
  const { width, height, data } = image;
  const total = width * height;
  let transparentCount = 0;
  for (let i = 0; i < total; i++) {
    if (data[i * 4 + 3] < 250) transparentCount++;
  }
  const useAlpha = transparentCount > total * 0.01;
  const mask = new Uint8Array(total);
  if (useAlpha) {
    for (let i = 0; i < total; i++) {
      mask[i] = data[i * 4 + 3] > 20 ? 1 : 0;
    }
    return mask;
  }
  const [br, bg, bb] = sampleCornerRgb(image);
  const threshSq = 30 * 30;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const dr = data[o] - br;
    const dg = data[o + 1] - bg;
    const db = data[o + 2] - bb;
    mask[i] = dr * dr + dg * dg + db * db > threshSq ? 1 : 0;
  }
  return mask;
}

function bestAxisSplit(
  lineDensity: Float64Array,
  otherBandHasContent: (start: number, end: number) => number,
  totalLen: number,
  maxSplits: number,
  otherLen: number,
): { count: number; score: number } {
  // Count distinct foreground intervals separated by near-empty valleys
  let valleySplits = 0;
  let inPeak = false;
  let seenGap = false;
  for (let i = 0; i < totalLen; i++) {
    const active = lineDensity[i] > 0.02;
    if (active) {
      if (!inPeak && seenGap) valleySplits++;
      inPeak = true;
      seenGap = false;
    } else if (inPeak) {
      inPeak = false;
      seenGap = true;
    }
  }
  const detectedSegments = valleySplits + (inPeak || seenGap ? 1 : 0);

  let bestCount = 1;
  // Score for n = 1 (zero cuts, penalised if multiple clearly separated segments exist)
  let bestScore = detectedSegments <= 1 ? 0.9 : 0.4;

  for (let n = 2; n <= maxSplits; n++) {
    const cellLen = totalLen / n;
    if (cellLen < 16) break;

    let sumCutLeak = 0;
    let maxCutLeak = 0;
    for (let k = 1; k < n; k++) {
      const cut = roundedBoundary(k, n, totalLen);
      const lo = Math.max(0, cut - 1);
      const hi = Math.min(totalLen - 1, cut + 1);
      let localMin = 1;
      for (let p = lo; p <= hi; p++) {
        if (lineDensity[p] < localMin) localMin = lineDensity[p];
      }
      sumCutLeak += localMin;
      if (localMin > maxCutLeak) maxCutLeak = localMin;
    }
    const meanCutLeak = sumCutLeak / (n - 1);

    // Check how many cells actually have foreground content
    let occupied = 0;
    for (let k = 0; k < n; k++) {
      const a = roundedBoundary(k, n, totalLen);
      const b = roundedBoundary(k + 1, n, totalLen);
      if (otherBandHasContent(a, b) > 0.005) occupied++;
    }
    const occupancy = occupied / n;

    // Heavily penalize cuts that slice through dense foreground ink
    const cutPenalty = meanCutLeak * 4 + maxCutLeak * 2.5;
    const divisibleBonus = totalLen % n === 0 ? 0.05 : 0;
    const segmentMatchBonus = detectedSegments > 1 && n === detectedSegments ? 0.2 : 0;
    const fineGridBonus = meanCutLeak <= 0.02 && occupancy >= 0.99 ? Math.min(0.15, n * 0.015) : 0;
    const aspectPenalty = cellLen < otherLen * 0.12 ? 0.25 : 0;

    const score =
      (1 - cutPenalty) * 0.65 +
      occupancy * 0.35 +
      divisibleBonus +
      segmentMatchBonus +
      fineGridBonus -
      aspectPenalty;

    if (score > bestScore) {
      bestScore = score;
      bestCount = n;
    }
  }

  return { count: bestCount, score: bestScore };
}

/** Guess rows and columns from projection gaps on foreground pixels. */
export function guessGrid(image: RgbaImage): GridGuess {
  const { width, height } = image;
  const mask = buildForegroundMask(image);

  const colDensity = new Float64Array(width);
  const rowDensity = new Float64Array(height);
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const v = mask[rowOffset + x];
      if (v) {
        rowSum++;
        colDensity[x]++;
      }
    }
    rowDensity[y] = rowSum / width;
  }
  for (let x = 0; x < width; x++) {
    colDensity[x] /= height;
  }

  const colCheck = bestAxisSplit(
    colDensity,
    (a, b) => {
      let sum = 0;
      for (let x = a; x < b; x++) sum += colDensity[x];
      return sum / Math.max(1, b - a);
    },
    width,
    Math.min(16, Math.floor(width / 16)),
    height,
  );

  const rowCheck = bestAxisSplit(
    rowDensity,
    (a, b) => {
      let sum = 0;
      for (let y = a; y < b; y++) sum += rowDensity[y];
      return sum / Math.max(1, b - a);
    },
    height,
    Math.min(12, Math.floor(height / 16)),
    width,
  );

  const rows = rowCheck.count;
  const cols = colCheck.count;
  return {
    rows,
    cols,
    confidence: Number(((colCheck.score + rowCheck.score) / 2).toFixed(2)),
    cellWidth: Math.round(width / cols),
    cellHeight: Math.round(height / rows),
  };
}

export interface SlicedSheet {
  cellWidth: number;
  cellHeight: number;
  frames: Uint8ClampedArray[];
}

/** Slice sheet into uniform-size RGBA frame buffers without resampling. */
export function sliceSheet(image: RgbaImage, rows: number, cols: number): SlicedSheet {
  const boxes = computeGridBoxes(image.width, image.height, rows, cols);
  let cellWidth = 1;
  let cellHeight = 1;
  for (const b of boxes) {
    cellWidth = Math.max(cellWidth, b.x1 - b.x0);
    cellHeight = Math.max(cellHeight, b.y1 - b.y0);
  }

  const frames: Uint8ClampedArray[] = [];
  for (const box of boxes) {
    const out = new Uint8ClampedArray(cellWidth * cellHeight * 4);
    const bw = box.x1 - box.x0;
    const bh = box.y1 - box.y0;
    for (let y = 0; y < bh; y++) {
      const srcStart = ((box.y0 + y) * image.width + box.x0) * 4;
      const dstStart = y * cellWidth * 4;
      out.set(image.data.subarray(srcStart, srcStart + bw * 4), dstStart);
    }
    frames.push(out);
  }

  return { cellWidth, cellHeight, frames };
}
