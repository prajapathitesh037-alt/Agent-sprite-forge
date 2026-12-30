import type { BgCleanOptions, RgbaImage } from "./types";

/** True when at least 0.5% of pixels already carry non-opaque alpha. */
export function hasRealTransparency(rgba: Uint8ClampedArray): boolean {
  const total = rgba.length / 4;
  if (total === 0) return false;
  let nonOpaque = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 250) nonOpaque++;
  }
  return nonOpaque >= Math.max(1, total * 0.005);
}

/** Sample 4x4 corner patches and return the robust median background RGB. */
export function sampleCornerColor(image: RgbaImage): [number, number, number] {
  const { width, height, data } = image;
  const patch = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 8)));
  const corners: [number, number][] = [
    [0, 0],
    [Math.max(0, width - patch), 0],
    [0, Math.max(0, height - patch)],
    [Math.max(0, width - patch), Math.max(0, height - patch)],
  ];

  const samples: [number, number, number][] = [];
  for (const [cx, cy] of corners) {
    for (let dy = 0; dy < patch; dy++) {
      for (let dx = 0; dx < patch; dx++) {
        const idx = ((cy + dy) * width + (cx + dx)) * 4;
        if (data[idx + 3] >= 128) {
          samples.push([data[idx], data[idx + 1], data[idx + 2]]);
        }
      }
    }
  }
  if (samples.length === 0) return [255, 0, 255];

  const rs = samples.map((s) => s[0]).sort((a, b) => a - b);
  const gs = samples.map((s) => s[1]).sort((a, b) => a - b);
  const bs = samples.map((s) => s[2]).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

function rgbDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

/**
 * Clean a single frame or full sheet buffer without resampling.
 * - Keeps native alpha if mode=keep or (mode=auto && hasRealTransparency).
 * - Otherwise flood-fills from the outer borders using sampled corner RGB + tolerance.
 */
export function cleanBackground(
  image: RgbaImage,
  options: BgCleanOptions,
  sheetCornerColor?: [number, number, number],
): { data: Uint8ClampedArray; sampledColor: [number, number, number]; usedFloodFill: boolean } {
  const { width, height, data } = image;
  const total = width * height;
  const out = new Uint8ClampedArray(data);
  const sampledColor = options.bgColorOverride ?? sheetCornerColor ?? sampleCornerColor(image);
  const [bgR, bgG, bgB] = sampledColor;

  const keepAlpha =
    options.mode === "keep" || (options.mode === "auto" && hasRealTransparency(data));
  let usedFloodFill = false;

  if (!keepAlpha) {
    usedFloodFill = true;
    const tolSq = options.tolerance * options.tolerance;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const tryEnqueue = (x: number, y: number) => {
      const idx = y * width + x;
      if (visited[idx]) return;
      const o = idx * 4;
      if (out[o + 3] === 0) {
        visited[idx] = 1;
        queue[tail++] = idx;
        return;
      }
      if (rgbDistSq(out[o], out[o + 1], out[o + 2], bgR, bgG, bgB) <= tolSq) {
        visited[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < width; x++) {
      tryEnqueue(x, 0);
      tryEnqueue(x, height - 1);
    }
    for (let y = 0; y < height; y++) {
      tryEnqueue(0, y);
      tryEnqueue(width - 1, y);
    }

    while (head < tail) {
      const idx = queue[head++];
      const o = idx * 4;
      out[o] = 0;
      out[o + 1] = 0;
      out[o + 2] = 0;
      out[o + 3] = 0;

      const x = idx % width;
      const y = (idx - x) / width;
      if (x > 0) tryEnqueue(x - 1, y);
      if (x + 1 < width) tryEnqueue(x + 1, y);
      if (y > 0) tryEnqueue(x, y - 1);
      if (y + 1 < height) tryEnqueue(x, y + 1);
    }
  }

  // Optional: remove enclosed background-colored gaps inside loops (arms/legs)
  if (options.removeEnclosedGaps && (!keepAlpha || options.bgColorOverride)) {
    const gapTol = Math.max(8, options.tolerance * 0.85);
    const gapTolSq = gapTol * gapTol;
    const isGapCandidate = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      if (out[o + 3] > 0 && rgbDistSq(out[o], out[o + 1], out[o + 2], bgR, bgG, bgB) <= gapTolSq) {
        isGapCandidate[i] = 1;
      }
    }

    // Flood enclosed pockets; discard pockets only if they are bounded (don't touch all edges)
    // and their color closely matches the background color.
    const seen = new Uint8Array(total);
    const stack = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      if (!isGapCandidate[i] || seen[i]) continue;
      let sp = 0;
      let compCount = 0;
      const compPixels: number[] = [];
      let touchesOpaqueBorder = false;
      seen[i] = 1;
      stack[sp++] = i;
      while (sp > 0) {
        const cur = stack[--sp];
        compPixels.push(cur);
        compCount++;
        const x = cur % width;
        const y = (cur - x) / width;
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
          touchesOpaqueBorder = true;
        }
        const neighbors = [
          x > 0 ? cur - 1 : -1,
          x + 1 < width ? cur + 1 : -1,
          y > 0 ? cur - width : -1,
          y + 1 < height ? cur + width : -1,
        ];
        for (const n of neighbors) {
          if (n >= 0 && isGapCandidate[n] && !seen[n]) {
            seen[n] = 1;
            stack[sp++] = n;
          }
        }
      }
      if (!touchesOpaqueBorder && compCount >= 2) {
        for (const p of compPixels) {
          const o = p * 4;
          out[o] = 0;
          out[o + 1] = 0;
          out[o + 2] = 0;
          out[o + 3] = 0;
        }
      }
    }
  }

  // Optional: remove colour spill on edge pixels adjacent to transparency
  if (options.removeSpill) {
    const boundary = new Uint8Array(total);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (out[idx * 4 + 3] === 0) continue;
        let nearTransparent = false;
        for (let dy = -2; dy <= 2 && !nearTransparent; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            if (out[(ny * width + nx) * 4 + 3] === 0) {
              nearTransparent = true;
              break;
            }
          }
        }
        if (nearTransparent) boundary[idx] = 1;
      }
    }

    const spillMaxDist = Math.max(120, options.tolerance * 2.5);
    for (let i = 0; i < total; i++) {
      if (!boundary[i]) continue;
      const o = i * 4;
      const r = out[o];
      const g = out[o + 1];
      const b = out[o + 2];
      const dist = Math.sqrt(rgbDistSq(r, g, b, bgR, bgG, bgB));
      if (dist >= spillMaxDist) continue;

      // Neutralize background color bias while keeping pixel luminance
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const bgLuma = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      const strength = Math.max(0.15, Math.min(1, 1 - dist / spillMaxDist));

      // Subtract excess chroma pointing toward bgColor and restore luminance
      const nr = r - (bgR - bgLuma) * strength * 0.8;
      const ng = g - (bgG - bgLuma) * strength * 0.8;
      const nb = b - (bgB - bgLuma) * strength * 0.8;
      const newLuma = 0.299 * nr + 0.587 * ng + 0.114 * nb;
      const shift = newLuma > 1 ? luma - newLuma : 0;

      out[o] = Math.max(0, Math.min(255, Math.round(nr + shift * 0.4)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round(ng + shift * 0.4)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round(nb + shift * 0.4)));
    }
  }

  // Optional: soften outer 1px alpha rim without blurring interior pixels
  if (options.softenEdges) {
    const alphaCopy = new Uint8ClampedArray(total);
    for (let i = 0; i < total; i++) alphaCopy[i] = out[i * 4 + 3];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const a = alphaCopy[idx];
        if (a === 0) continue;
        let zeroNeighbors = 0;
        if (x === 0 || alphaCopy[idx - 1] === 0) zeroNeighbors++;
        if (x + 1 >= width || alphaCopy[idx + 1] === 0) zeroNeighbors++;
        if (y === 0 || alphaCopy[idx - width] === 0) zeroNeighbors++;
        if (y + 1 >= height || alphaCopy[idx + width] === 0) zeroNeighbors++;
        if (zeroNeighbors >= 2) {
          const factor = zeroNeighbors === 4 ? 0.25 : zeroNeighbors === 3 ? 0.45 : 0.72;
          out[idx * 4 + 3] = Math.round(a * factor);
        }
      }
    }
  }

  return { data: out, sampledColor, usedFloodFill };
}
