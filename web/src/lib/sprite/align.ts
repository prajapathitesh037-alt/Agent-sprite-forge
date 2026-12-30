import type { FrameAnchor, FrameState } from "./types";

export const SOLID_ALPHA_THRESHOLD = 127;
export const VISIBLE_ALPHA_THRESHOLD = 16;

/**
 * Measure a frame's feet anchor:
 * - Y: lowest opaque row (alpha > 127, fallback > 16)
 * - X: horizontal mean of opaque pixels in the lowest 10% of the character height
 */
export function measureFrameAnchor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): FrameAnchor | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let opaqueCount = 0;
  let threshold = SOLID_ALPHA_THRESHOLD;

  const scanBounds = (thresh: number) => {
    minX = width;
    minY = height;
    maxX = -1;
    maxY = -1;
    opaqueCount = 0;
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        if (rgba[(rowOff + x) * 4 + 3] > thresh) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          opaqueCount++;
        }
      }
    }
  };

  scanBounds(threshold);
  if (opaqueCount === 0) {
    threshold = VISIBLE_ALPHA_THRESHOLD;
    scanBounds(threshold);
  }
  if (opaqueCount === 0) return null;

  const charHeight = maxY - minY + 1;
  const bandRows = Math.max(1, Math.ceil(charHeight * 0.1));
  const bandTop = Math.max(minY, maxY - bandRows + 1);

  let sumX = 0;
  let bandCount = 0;
  for (let y = bandTop; y <= maxY; y++) {
    const rowOff = y * width;
    for (let x = minX; x <= maxX; x++) {
      if (rgba[(rowOff + x) * 4 + 3] > threshold) {
        sumX += x;
        bandCount++;
      }
    }
  }

  const footX = bandCount > 0 ? Math.round(sumX / bandCount) : Math.round((minX + maxX) / 2);
  return {
    footX,
    footY: maxY,
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: charHeight,
    opaqueCount,
  };
}

/**
 * Compute whole-pixel (offsetX, offsetY) alignment so grounded frames share one
 * horizontal center and one ground line without altering in-air frames' Y.
 */
export function computeAutoAlignment(
  frames: Pick<FrameState, "cleaned" | "width" | "height" | "inAir" | "offsetY">[],
): { offsetX: number; offsetY: number }[] {
  if (frames.length === 0) return [];
  const anchors = frames.map((f) => measureFrameAnchor(f.cleaned, f.width, f.height));
  const width = frames[0].width;
  const height = frames[0].height;

  const groundedYs: number[] = [];
  let maxCharHeight = 0;
  for (let i = 0; i < frames.length; i++) {
    const a = anchors[i];
    if (!a) continue;
    maxCharHeight = Math.max(maxCharHeight, a.height);
    if (!frames[i].inAir) groundedYs.push(a.footY);
  }

  // Pick a target ground Y near the lower end without clipping the tallest frame's head
  let targetY = Math.round(height * 0.88);
  if (groundedYs.length > 0) {
    const sorted = [...groundedYs].sort((a, b) => a - b);
    targetY = sorted[Math.floor(sorted.length / 2)];
    targetY = Math.max(targetY, Math.min(height - 2, maxCharHeight));
  }
  const targetX = Math.floor(width / 2);

  return frames.map((f, idx) => {
    const a = anchors[idx];
    if (!a) return { offsetX: 0, offsetY: 0 };
    const offsetX = targetX - a.footX;
    const offsetY = f.inAir ? f.offsetY : targetY - a.footY;
    return { offsetX, offsetY };
  });
}

/** Render a frame shifted by exact whole pixels onto a clean transparent buffer (no resampling). */
export function shiftFramePixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  offsetX: number,
  offsetY: number,
): Uint8ClampedArray {
  const dx = Math.round(offsetX);
  const dy = Math.round(offsetY);
  if (dx === 0 && dy === 0) return new Uint8ClampedArray(src);

  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ny = y + dy;
    if (ny < 0 || ny >= height) continue;
    for (let x = 0; x < width; x++) {
      const nx = x + dx;
      if (nx < 0 || nx >= width) continue;
      const srcIdx = (y * width + x) * 4;
      if (src[srcIdx + 3] === 0) continue;
      const dstIdx = (ny * width + nx) * 4;
      out[dstIdx] = src[srcIdx];
      out[dstIdx + 1] = src[srcIdx + 1];
      out[dstIdx + 2] = src[srcIdx + 2];
      out[dstIdx + 3] = src[srcIdx + 3];
    }
  }
  return out;
}

/** Expand every frame's canvas by `marginPx` on each side (whole pixels, zero resampling). */
export function padFramesMargin(frames: FrameState[], marginPx = 4): FrameState[] {
  const m = Math.max(1, Math.round(marginPx));
  return frames.map((f) => {
    const nw = f.width + m * 2;
    const nh = f.height + m * 2;
    const copyPlane = (src: Uint8ClampedArray) => {
      const dst = new Uint8ClampedArray(nw * nh * 4);
      for (let y = 0; y < f.height; y++) {
        const srcOff = y * f.width * 4;
        const dstOff = ((y + m) * nw + m) * 4;
        dst.set(src.subarray(srcOff, srcOff + f.width * 4), dstOff);
      }
      return dst;
    };
    return {
      ...f,
      width: nw,
      height: nh,
      cleaned: copyPlane(f.cleaned),
      raw: copyPlane(f.raw),
    };
  });
}
