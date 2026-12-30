"use client";

import React, { useEffect, useRef } from "react";
import { computeGridBoxes, measureFrameAnchor, shiftFramePixels } from "@/lib/sprite";
import type { FrameState, PreviewBackdrop, ThemeMode } from "@/lib/sprite";

interface SheetGridOverlayProps {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  rows: number;
  cols: number;
  activeFrameIndex: number;
  onSelectCell?: (index: number) => void;
}

/** Shows the uploaded sheet with live row/column cut lines drawn on top. */
export function SheetGridOverlay({
  width,
  height,
  rgba,
  rows,
  cols,
  activeFrameIndex,
  onSelectCell,
}: SheetGridOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
    ctx.putImageData(imgData, 0, 0);

    const boxes = computeGridBoxes(width, height, rows, cols);
    ctx.lineWidth = Math.max(1, Math.round(Math.min(width, height) / 220));
    for (const box of boxes) {
      const bw = box.x1 - box.x0;
      const bh = box.y1 - box.y0;
      const isActive = box.index === activeFrameIndex;
      ctx.strokeStyle = isActive ? "rgba(56, 189, 248, 0.95)" : "rgba(250, 204, 21, 0.85)";
      ctx.strokeRect(box.x0 + 0.5, box.y0 + 0.5, Math.max(0, bw - 1), Math.max(0, bh - 1));
    }
  }, [width, height, rgba, rows, cols, activeFrameIndex]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectCell || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * width;
    const ry = ((e.clientY - rect.top) / Math.max(1, rect.height)) * height;
    const boxes = computeGridBoxes(width, height, rows, cols);
    const hit = boxes.find((b) => rx >= b.x0 && rx < b.x1 && ry >= b.y0 && ry < b.y1);
    if (hit) onSelectCell(hit.index);
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="pixelated max-h-64 w-full object-contain cursor-pointer rounded-lg border border-slate-700/40"
      title="Click a cell to jump to that frame"
    />
  );
}

function backdropClass(backdrop: PreviewBackdrop, theme: ThemeMode): string {
  if (backdrop === "light") return "bg-white";
  if (backdrop === "dark") return "bg-slate-950";
  return theme === "dark" ? "bg-checker-dark" : "bg-checker-light";
}

function renderBufferToCanvas(
  canvas: HTMLCanvasElement,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options?: {
    onionRgba?: Uint8ClampedArray | null;
    groundY?: number | null;
    showAnchor?: boolean;
  },
) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, width, height);

  if (options?.onionRgba) {
    const off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    const offCtx = off.getContext("2d");
    if (offCtx) {
      offCtx.putImageData(new ImageData(new Uint8ClampedArray(options.onionRgba), width, height), 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(off, 0, 0);
      ctx.restore();
    }
  }

  const fg = document.createElement("canvas");
  fg.width = width;
  fg.height = height;
  const fgCtx = fg.getContext("2d");
  if (fgCtx) {
    fgCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    ctx.drawImage(fg, 0, 0);
  }

  if (options?.groundY !== null && options?.groundY !== undefined) {
    ctx.strokeStyle = "rgba(34, 211, 238, 0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, options.groundY + 0.5);
    ctx.lineTo(width, options.groundY + 0.5);
    ctx.stroke();
  }

  if (options?.showAnchor) {
    const anchor = measureFrameAnchor(rgba, width, height);
    if (anchor) {
      ctx.fillStyle = "#f43f5e";
      ctx.fillRect(anchor.footX - 1, anchor.footY - 1, 3, 3);
    }
  }
}

interface AnimationStageProps {
  frames: FrameState[];
  activeIndex: number;
  backdrop: PreviewBackdrop;
  theme: ThemeMode;
  onionSkin: boolean;
  showGroundLine: boolean;
  sideBySide: boolean;
}

/** Main animation stage supporting onion skin, ground line, and side-by-side Before/After. */
export function AnimationStage({
  frames,
  activeIndex,
  backdrop,
  theme,
  onionSkin,
  showGroundLine,
  sideBySide,
}: AnimationStageProps) {
  const afterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beforeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const current = frames[activeIndex];
  const prevIndex = frames.length > 1 ? (activeIndex - 1 + frames.length) % frames.length : -1;
  const prevFrame = prevIndex >= 0 ? frames[prevIndex] : null;

  // Shared ground line Y from grounded frames
  let groundY: number | null = null;
  if (showGroundLine && frames.length > 0) {
    const groundedYs: number[] = [];
    for (const f of frames) {
      if (f.inAir) continue;
      const shifted = shiftFramePixels(f.cleaned, f.width, f.height, f.offsetX, f.offsetY);
      const a = measureFrameAnchor(shifted, f.width, f.height);
      if (a) groundedYs.push(a.footY);
    }
    if (groundedYs.length > 0) {
      groundedYs.sort((a, b) => a - b);
      groundY = groundedYs[Math.floor(groundedYs.length / 2)];
    }
  }

  useEffect(() => {
    if (!current || !afterCanvasRef.current) return;
    const afterBuf = shiftFramePixels(
      current.cleaned,
      current.width,
      current.height,
      current.offsetX,
      current.offsetY,
    );
    const onionBuf =
      onionSkin && prevFrame
        ? shiftFramePixels(
            prevFrame.cleaned,
            prevFrame.width,
            prevFrame.height,
            prevFrame.offsetX,
            prevFrame.offsetY,
          )
        : null;

    renderBufferToCanvas(afterCanvasRef.current, afterBuf, current.width, current.height, {
      onionRgba: onionBuf,
      groundY,
      showAnchor: showGroundLine,
    });

    if (sideBySide && beforeCanvasRef.current) {
      renderBufferToCanvas(beforeCanvasRef.current, current.raw, current.width, current.height, {
        groundY,
        showAnchor: false,
      });
    }
  }, [current, prevFrame, onionSkin, showGroundLine, groundY, sideBySide]);

  if (!current) return null;
  const bg = backdropClass(backdrop, theme);

  return (
    <div className={`grid gap-3 ${sideBySide ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
      {sideBySide && (
        <div className="flex flex-col items-center gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-rose-400">
            Before (Raw)
          </span>
          <div
            className={`relative flex h-64 w-full items-center justify-center rounded-xl border border-slate-700/40 p-2 ${bg}`}
          >
            <canvas
              ref={beforeCanvasRef}
              className="pixelated h-full w-full object-contain"
              aria-label="Before preview"
            />
          </div>
        </div>
      )}

      <div className="flex flex-col items-center gap-1.5">
        {sideBySide && (
          <span className="text-xs font-semibold uppercase tracking-wider text-sky-400">
            After (Cleaned &amp; Aligned)
          </span>
        )}
        <div
          className={`relative flex h-64 w-full items-center justify-center rounded-xl border border-slate-700/40 p-2 ${bg}`}
        >
          <canvas
            ref={afterCanvasRef}
            className="pixelated h-full w-full object-contain"
            aria-label="Cleaned sprite animation preview"
          />
          {current.inAir && (
            <span className="absolute top-2 right-2 rounded-full bg-amber-500/90 px-2 py-0.5 text-[11px] font-semibold text-slate-950">
              In Air
            </span>
          )}
          {current.empty && (
            <span className="absolute top-2 left-2 rounded-full bg-rose-500/90 px-2 py-0.5 text-[11px] font-semibold text-white">
              Empty Frame
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface FrameThumbProps {
  frame: FrameState;
  index: number;
  active: boolean;
  backdrop: PreviewBackdrop;
  theme: ThemeMode;
  onSelect: () => void;
}

export function FrameThumbnail({
  frame,
  index,
  active,
  backdrop,
  theme,
  onSelect,
}: FrameThumbProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const shifted = shiftFramePixels(
      frame.cleaned,
      frame.width,
      frame.height,
      frame.offsetX,
      frame.offsetY,
    );
    renderBufferToCanvas(canvas, shifted, frame.width, frame.height);
  }, [frame]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative flex flex-col items-center rounded-lg border p-1 transition focus:outline-none focus:ring-2 focus:ring-sky-400 ${
        active
          ? "border-sky-400 ring-2 ring-sky-400/40"
          : "border-slate-600/40 hover:border-slate-400"
      }`}
      title={`Frame ${index + 1}${frame.inAir ? " (In Air)" : ""}${frame.empty ? " (Empty)" : ""}`}
    >
      <div className={`h-14 w-14 overflow-hidden rounded ${backdropClass(backdrop, theme)}`}>
        <canvas ref={ref} className="pixelated h-full w-full object-contain" />
      </div>
      <span className="mt-1 text-[11px] font-medium tabular-nums opacity-80">#{index + 1}</span>
      {frame.inAir && (
        <span className="absolute -top-1.5 -right-1.5 rounded bg-amber-400 px-1 text-[9px] font-bold text-slate-950">
          AIR
        </span>
      )}
      {frame.empty && (
        <span className="absolute -top-1.5 -left-1.5 rounded bg-rose-500 px-1 text-[9px] font-bold text-white">
          !
        </span>
      )}
    </button>
  );
}
