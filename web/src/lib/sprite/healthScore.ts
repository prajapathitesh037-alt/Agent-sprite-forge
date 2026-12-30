import { measureFrameAnchor, shiftFramePixels, SOLID_ALPHA_THRESHOLD, VISIBLE_ALPHA_THRESHOLD } from "./align";
import type { FrameState, HealthIssue, HealthReport } from "./types";

function popStdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  let variance = 0;
  for (const v of values) {
    const d = v - mean;
    variance += d * d;
  }
  return Math.sqrt(variance / values.length);
}

/**
 * Compute SpriteDoctor Health Score (0 to 100) matching the exact phase spec:
 * - Leftover background: min(30, share * 300)
 * - Feet jitter (ignoring in-air frames): min(30, (stddev(footY) / cellHeight) * 1000)
 * - Size changes: min(20, (stddev(height) / mean(height)) * 200)
 * - Touches cell edge: 5 per frame, max 10
 * - Near-duplicate neighbours: 5 per pair, max 10
 */
export function computeHealthScore(
  frames: FrameState[],
  bgColor: [number, number, number] | null,
): HealthReport {
  const disclaimer =
    "Rough guide only: measures technical cleanup and alignment, not artistic quality.";

  if (frames.length === 0) {
    return {
      score: 0,
      disclaimer,
      issues: [],
      stats: {
        leftoverBgShare: 0,
        feetJitterRatio: 0,
        feetStdDevPx: 0,
        sizeChangeRatio: 0,
        heightStdDevPx: 0,
        meanHeightPx: 0,
        edgeTouchCount: 0,
        nearDuplicatePairs: [],
        evaluatedGroundFrames: 0,
      },
    };
  }

  const width = frames[0].width;
  const height = frames[0].height;
  const shiftedFrames = frames.map((f) =>
    shiftFramePixels(f.cleaned, f.width, f.height, f.offsetX, f.offsetY),
  );
  const anchors = shiftedFrames.map((buf) => measureFrameAnchor(buf, width, height));

  // 1. Leftover background: share of edge pixels close to bgColor
  let totalEdgePixels = 0;
  let bgCloseEdgePixels = 0;
  const bgAffectedFrames: number[] = [];
  const bgThreshSq = 48 * 48;

  for (let fi = 0; fi < shiftedFrames.length; fi++) {
    const buf = shiftedFrames[fi];
    let frameEdge = 0;
    let frameBgClose = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const o = idx * 4;
        const a = buf[o + 3];
        if (a <= VISIBLE_ALPHA_THRESHOLD) continue;

        const isEdge =
          x === 0 ||
          y === 0 ||
          x === width - 1 ||
          y === height - 1 ||
          buf[(idx - 1) * 4 + 3] <= VISIBLE_ALPHA_THRESHOLD ||
          buf[(idx + 1) * 4 + 3] <= VISIBLE_ALPHA_THRESHOLD ||
          buf[(idx - width) * 4 + 3] <= VISIBLE_ALPHA_THRESHOLD ||
          buf[(idx + width) * 4 + 3] <= VISIBLE_ALPHA_THRESHOLD;

        if (!isEdge) continue;
        frameEdge++;
        if (bgColor) {
          const dr = buf[o] - bgColor[0];
          const dg = buf[o + 1] - bgColor[1];
          const db = buf[o + 2] - bgColor[2];
          if (dr * dr + dg * dg + db * db <= bgThreshSq) {
            frameBgClose++;
          }
        }
      }
    }

    totalEdgePixels += frameEdge;
    bgCloseEdgePixels += frameBgClose;
    if (frameEdge > 0 && frameBgClose / frameEdge >= 0.015) {
      bgAffectedFrames.push(fi);
    }
  }

  const leftoverBgShare = totalEdgePixels > 0 ? bgCloseEdgePixels / totalEdgePixels : 0;
  const bgPenalty = Math.min(30, leftoverBgShare * 300);

  // 2. Feet jitter (ignore in-air frames)
  const groundedIndices: number[] = [];
  const groundedFootYs: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    const anchor = anchors[i];
    if (!anchor || frames[i].inAir) continue;
    groundedIndices.push(i);
    groundedFootYs.push(anchor.footY);
  }
  const feetStdDevPx = popStdDev(groundedFootYs);
  const feetJitterRatio = height > 0 ? feetStdDevPx / height : 0;
  const feetPenalty = Math.min(30, feetJitterRatio * 1000);
  const feetMean =
    groundedFootYs.length > 0
      ? groundedFootYs.reduce((a, b) => a + b, 0) / groundedFootYs.length
      : 0;
  const feetAffected = groundedIndices.filter((idx) => {
    const a = anchors[idx];
    return a ? Math.abs(a.footY - feetMean) > 1.5 : false;
  });

  // 3. Size changes (stddev of height / mean height)
  const nonEmptyIndices: number[] = [];
  const heights: number[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (!a) continue;
    nonEmptyIndices.push(i);
    heights.push(a.height);
  }
  const meanHeightPx =
    heights.length > 0 ? heights.reduce((a, b) => a + b, 0) / heights.length : 0;
  const heightStdDevPx = popStdDev(heights);
  const sizeChangeRatio = meanHeightPx > 0 ? heightStdDevPx / meanHeightPx : 0;
  const sizePenalty = Math.min(20, sizeChangeRatio * 200);
  const sizeAffected = nonEmptyIndices.filter((idx) => {
    const a = anchors[idx];
    return a && meanHeightPx > 0 ? Math.abs(a.height - meanHeightPx) / meanHeightPx > 0.05 : false;
  });

  // 4. Touches cell edge (5 each, max 10)
  const edgeAffected: number[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (!a) continue;
    if (a.minX === 0 || a.minY === 0 || a.maxX === width - 1 || a.maxY === height - 1) {
      edgeAffected.push(i);
    }
  }
  const edgePenalty = Math.min(10, edgeAffected.length * 5);

  // 5. Near-duplicate neighbours (5 each, max 10)
  const nearDuplicatePairs: [number, number][] = [];
  const dupFrameSet = new Set<number>();
  for (let i = 0; i + 1 < shiftedFrames.length; i++) {
    const a = shiftedFrames[i];
    const b = shiftedFrames[i + 1];
    const aa = anchors[i];
    const ab = anchors[i + 1];
    if (!aa || !ab) continue;

    let inter = 0;
    let union = 0;
    let colorDiffSum = 0;
    for (let p = 0; p < width * height; p++) {
      const o = p * 4;
      const sa = a[o + 3] > SOLID_ALPHA_THRESHOLD;
      const sb = b[o + 3] > SOLID_ALPHA_THRESHOLD;
      if (sa || sb) {
        union++;
        if (sa && sb) {
          inter++;
          colorDiffSum +=
            (Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2])) /
            3;
        }
      }
    }
    const iou = union > 0 ? inter / union : 0;
    const meanColorDiff = inter > 0 ? colorDiffSum / inter : 255;
    if (iou >= 0.95 && meanColorDiff <= 12) {
      nearDuplicatePairs.push([i, i + 1]);
      dupFrameSet.add(i);
      dupFrameSet.add(i + 1);
    }
  }
  const dupPenalty = Math.min(10, nearDuplicatePairs.length * 5);

  const totalPenalty = bgPenalty + feetPenalty + sizePenalty + edgePenalty + dupPenalty;
  const score = Math.max(0, Math.min(100, Math.round(100 - totalPenalty)));

  const issues: HealthIssue[] = [
    {
      id: "leftover_background",
      label: "Leftover background",
      penalty: Number(bgPenalty.toFixed(1)),
      maxPenalty: 30,
      detail: `${(leftoverBgShare * 100).toFixed(1)}% of edge pixels match the background color`,
      affectedFrames: bgAffectedFrames,
      fixable: bgPenalty > 0.5,
    },
    {
      id: "feet_jitter",
      label: "Feet jitter",
      penalty: Number(feetPenalty.toFixed(1)),
      maxPenalty: 30,
      detail:
        groundedFootYs.length < 2
          ? "Need at least 2 grounded frames to measure jitter"
          : `Foot Y std-dev ${feetStdDevPx.toFixed(1)} px (${(feetJitterRatio * 100).toFixed(2)}% of cell height)`,
      affectedFrames: feetAffected,
      fixable: feetPenalty > 0.5 && groundedFootYs.length >= 2,
    },
    {
      id: "size_changes",
      label: "Size changes",
      penalty: Number(sizePenalty.toFixed(1)),
      maxPenalty: 20,
      detail: `Height std-dev ${heightStdDevPx.toFixed(1)} px across mean ${meanHeightPx.toFixed(1)} px`,
      affectedFrames: sizeAffected,
      fixable: false,
    },
    {
      id: "touches_edge",
      label: "Touches cell edge",
      penalty: edgePenalty,
      maxPenalty: 10,
      detail:
        edgeAffected.length === 0
          ? "All frames have clean margins"
          : `${edgeAffected.length} frame(s) touch a cell border`,
      affectedFrames: edgeAffected,
      fixable: edgeAffected.length > 0,
    },
    {
      id: "near_duplicates",
      label: "Near-duplicate neighbours",
      penalty: dupPenalty,
      maxPenalty: 10,
      detail:
        nearDuplicatePairs.length === 0
          ? "No stuck neighbour frames detected"
          : `${nearDuplicatePairs.length} neighbour pair(s) look nearly identical`,
      affectedFrames: Array.from(dupFrameSet).sort((a, b) => a - b),
      fixable: nearDuplicatePairs.length > 0,
    },
  ];

  return {
    score,
    disclaimer,
    issues,
    stats: {
      leftoverBgShare,
      feetJitterRatio,
      feetStdDevPx,
      sizeChangeRatio,
      heightStdDevPx,
      meanHeightPx,
      edgeTouchCount: edgeAffected.length,
      nearDuplicatePairs,
      evaluatedGroundFrames: groundedFootYs.length,
    },
  };
}
