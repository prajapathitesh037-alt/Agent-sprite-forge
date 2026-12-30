import {
  buildAnimatedGif,
  buildAsepriteJson,
  buildCleanedSheet,
  buildFramesZip,
  buildPhaserSnippet,
  buildShareGif,
  cleanBackground,
  computeAutoAlignment,
  computeHealthScore,
  guessGrid,
  hasRealTransparency,
  measureFrameAnchor,
  sampleCornerColor,
  sliceSheet,
} from "../lib/sprite";
import type { BgCleanOptions, FrameState, GridGuess, HealthReport } from "../lib/sprite";

export type WorkerRequest =
  | {
      id: number;
      type: "processSheet";
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
      rows?: number;
      cols?: number;
      bgOptions: BgCleanOptions;
      autoAlign: boolean;
    }
  | {
      id: number;
      type: "recleanFrames";
      frames: {
        id: string;
        sourceIndex: number;
        width: number;
        height: number;
        raw: Uint8ClampedArray;
        offsetX: number;
        offsetY: number;
        inAir: boolean;
      }[];
      bgOptions: BgCleanOptions;
      sheetCornerColor: [number, number, number] | null;
      hasNativeAlpha: boolean;
      autoAlign: boolean;
    }
  | {
      id: number;
      type: "scoreAndAlign";
      frames: FrameState[];
      bgColor: [number, number, number] | null;
      autoAlign: boolean;
    }
  | {
      id: number;
      type: "exportBundle";
      frames: FrameState[];
      cols: number;
      fps: number;
      beforeReport: HealthReport;
      afterReport: HealthReport;
    };

export type WorkerResponse =
  | {
      id: number;
      ok: true;
      type: "processSheet";
      guess: GridGuess;
      rows: number;
      cols: number;
      hasNativeAlpha: boolean;
      sampledColor: [number, number, number];
      frames: FrameState[];
      beforeReport: HealthReport;
      afterReport: HealthReport;
    }
  | {
      id: number;
      ok: true;
      type: "recleanFrames";
      frames: FrameState[];
      beforeReport: HealthReport;
      afterReport: HealthReport;
    }
  | {
      id: number;
      ok: true;
      type: "scoreAndAlign";
      frames: FrameState[];
      afterReport: HealthReport;
    }
  | {
      id: number;
      ok: true;
      type: "exportBundle";
      sheetPng: Uint8Array;
      framesZip: Uint8Array;
      animatedGif: Uint8Array;
      shareGif: Uint8Array;
      asepriteJson: string;
      phaserSnippet: string;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

interface WorkerScopeLike {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
}

const workerScope = globalThis as unknown as WorkerScopeLike;

function toFrameStates(
  rawFrames: Uint8ClampedArray[],
  width: number,
  height: number,
  bgOptions: BgCleanOptions,
  sheetCornerColor: [number, number, number],
  hasNativeAlpha: boolean,
  autoAlign: boolean,
): { frames: FrameState[]; beforeReport: HealthReport; afterReport: HealthReport } {
  const effectiveBg = hasNativeAlpha && !bgOptions.bgColorOverride ? null : sheetCornerColor;

  const rawStates: FrameState[] = rawFrames.map((raw, i) => {
    const anchor = measureFrameAnchor(raw, width, height);
    return {
      id: `frame-${i}`,
      sourceIndex: i,
      width,
      height,
      cleaned: raw,
      raw,
      offsetX: 0,
      offsetY: 0,
      inAir: false,
      empty: anchor === null,
    };
  });
  const beforeReport = computeHealthScore(rawStates, effectiveBg);

  const cleanedStates: FrameState[] = rawFrames.map((raw, i) => {
    const { data: cleaned } = cleanBackground(
      { width, height, data: raw },
      bgOptions,
      sheetCornerColor,
    );
    const anchor = measureFrameAnchor(cleaned, width, height);
    return {
      id: `frame-${i}`,
      sourceIndex: i,
      width,
      height,
      cleaned,
      raw,
      offsetX: 0,
      offsetY: 0,
      inAir: false,
      empty: anchor === null,
    };
  });

  if (autoAlign) {
    const offsets = computeAutoAlignment(cleanedStates);
    for (let i = 0; i < cleanedStates.length; i++) {
      cleanedStates[i].offsetX = offsets[i].offsetX;
      cleanedStates[i].offsetY = offsets[i].offsetY;
    }
  }

  const afterBgForScoring =
    bgOptions.mode === "keep" && hasNativeAlpha ? null : sheetCornerColor;
  const afterReport = computeHealthScore(cleanedStates, afterBgForScoring);

  return { frames: cleanedStates, beforeReport, afterReport };
}

workerScope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === "processSheet") {
      const sheet = { width: msg.width, height: msg.height, data: msg.rgba };
      const guess = guessGrid(sheet);
      const rows = msg.rows ?? guess.rows;
      const cols = msg.cols ?? guess.cols;
      const hasNativeAlpha = hasRealTransparency(msg.rgba);
      const sampledColor = msg.bgOptions.bgColorOverride ?? sampleCornerColor(sheet);
      const sliced = sliceSheet(sheet, rows, cols);
      const { frames, beforeReport, afterReport } = toFrameStates(
        sliced.frames,
        sliced.cellWidth,
        sliced.cellHeight,
        msg.bgOptions,
        sampledColor,
        hasNativeAlpha,
        msg.autoAlign,
      );
      workerScope.postMessage({
        id: msg.id,
        ok: true,
        type: "processSheet",
        guess,
        rows,
        cols,
        hasNativeAlpha,
        sampledColor,
        frames,
        beforeReport,
        afterReport,
      });
      return;
    }

    if (msg.type === "recleanFrames") {
      const cornerColor: [number, number, number] =
        msg.bgOptions.bgColorOverride ?? msg.sheetCornerColor ?? [255, 0, 255];
      const rawStates: FrameState[] = msg.frames.map((f) => ({
        ...f,
        cleaned: f.raw,
        offsetX: 0,
        offsetY: 0,
        empty: measureFrameAnchor(f.raw, f.width, f.height) === null,
      }));
      const beforeReport = computeHealthScore(rawStates, msg.sheetCornerColor);

      const cleanedStates: FrameState[] = msg.frames.map((f) => {
        const { data: cleaned } = cleanBackground(
          { width: f.width, height: f.height, data: f.raw },
          msg.bgOptions,
          cornerColor,
        );
        return {
          ...f,
          cleaned,
          empty: measureFrameAnchor(cleaned, f.width, f.height) === null,
        };
      });

      if (msg.autoAlign) {
        const offsets = computeAutoAlignment(cleanedStates);
        for (let i = 0; i < cleanedStates.length; i++) {
          cleanedStates[i].offsetX = offsets[i].offsetX;
          if (!cleanedStates[i].inAir) {
            cleanedStates[i].offsetY = offsets[i].offsetY;
          }
        }
      }

      const afterBgForScoring =
        msg.bgOptions.mode === "keep" && msg.hasNativeAlpha ? null : cornerColor;
      const afterReport = computeHealthScore(cleanedStates, afterBgForScoring);
      workerScope.postMessage({
        id: msg.id,
        ok: true,
        type: "recleanFrames",
        frames: cleanedStates,
        beforeReport,
        afterReport,
      });
      return;
    }

    if (msg.type === "scoreAndAlign") {
      const nextFrames = msg.frames.map((f) => ({ ...f }));
      if (msg.autoAlign) {
        const offsets = computeAutoAlignment(nextFrames);
        for (let i = 0; i < nextFrames.length; i++) {
          nextFrames[i].offsetX = offsets[i].offsetX;
          if (!nextFrames[i].inAir) {
            nextFrames[i].offsetY = offsets[i].offsetY;
          }
        }
      }
      const afterReport = computeHealthScore(nextFrames, msg.bgColor);
      workerScope.postMessage({
        id: msg.id,
        ok: true,
        type: "scoreAndAlign",
        frames: nextFrames,
        afterReport,
      });
      return;
    }

    if (msg.type === "exportBundle") {
      const sheet = buildCleanedSheet(msg.frames, msg.cols);
      const framesZip = buildFramesZip(msg.frames);
      const animatedGif = buildAnimatedGif(msg.frames, msg.fps);
      const shareGif = buildShareGif(
        msg.frames,
        msg.fps,
        msg.beforeReport,
        msg.afterReport,
      );
      const asepriteJson = buildAsepriteJson(msg.frames, msg.cols, msg.fps);
      const phaserSnippet = buildPhaserSnippet(msg.fps);
      workerScope.postMessage(
        {
          id: msg.id,
          ok: true,
          type: "exportBundle",
          sheetPng: sheet.sheetPng,
          framesZip,
          animatedGif,
          shareGif,
          asepriteJson,
          phaserSnippet,
        },
        [
          sheet.sheetPng.buffer,
          framesZip.buffer,
          animatedGif.buffer,
          shareGif.buffer,
        ],
      );
    }
  } catch (err) {
    workerScope.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
