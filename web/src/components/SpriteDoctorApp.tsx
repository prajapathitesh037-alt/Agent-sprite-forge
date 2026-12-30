"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_BG_OPTIONS,
  padFramesMargin,
} from "@/lib/sprite";
import type {
  BgCleanMode,
  BgCleanOptions,
  FrameState,
  HealthIssue,
  HealthReport,
  PreviewBackdrop,
  ThemeMode,
} from "@/lib/sprite";
import { SpriteWorkerClient } from "@/lib/workerClient";
import { ExportPanel, type ExportArtifacts } from "./ExportPanel";
import { HealthPanel } from "./HealthPanel";
import { ShowcaseSection } from "./ShowcaseSection";
import { AnimationStage, FrameThumbnail, SheetGridOverlay } from "./StudioCanvas";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_DIMENSION = 8192;
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

interface SamplePreset {
  id: string;
  file: string;
  title: string;
  subtitle: string;
  rows: number;
  cols: number;
  testId?: string;
}

const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: "knight",
    file: "knight-messy-2x4.png",
    title: "Knight Run (2x4)",
    subtitle: "Noisy magenta · Jitter · Jump",
    rows: 2,
    cols: 4,
    testId: "try-sample-btn",
  },
  {
    id: "slime",
    file: "slime-bounce-1x4.png",
    title: "Slime Bounce (1x4)",
    subtitle: "Native alpha · Airborne hop",
    rows: 1,
    cols: 4,
  },
  {
    id: "bot",
    file: "bot-attack-2x3.png",
    title: "Cyber Bot Slash (2x3)",
    subtitle: "Green screen · Arm loop",
    rows: 2,
    cols: 3,
  },
];

interface RawSheet {
  name: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const v = m[1];
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16),
  ];
}

async function decodeImageFileToRgba(blob: Blob): Promise<{
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}> {
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width > MAX_DIMENSION || bitmap.height > MAX_DIMENSION) {
      throw new Error(
        `Image is ${bitmap.width}x${bitmap.height}, which exceeds the ${MAX_DIMENSION}px browser limit. Resize it smaller first.`,
      );
    }
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create 2D canvas context.");
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, rgba: img.data };
  } finally {
    bitmap.close();
  }
}

export function SpriteDoctorApp() {
  const workerRef = useRef<SpriteWorkerClient | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [backdrop, setBackdrop] = useState<PreviewBackdrop>("checker");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [rawSheet, setRawSheet] = useState<RawSheet | null>(null);
  const [rows, setRows] = useState(2);
  const [cols, setCols] = useState(4);
  const [hasNativeAlpha, setHasNativeAlpha] = useState(false);
  const [sampledColor, setSampledColor] = useState<[number, number, number]>([255, 0, 255]);
  const [bgOptions, setBgOptions] = useState<BgCleanOptions>(DEFAULT_BG_OPTIONS);

  const [frames, setFrames] = useState<FrameState[]>([]);
  const [undoStack, setUndoStack] = useState<FrameState[][]>([]);
  const [redoStack, setRedoStack] = useState<FrameState[][]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const [beforeReport, setBeforeReport] = useState<HealthReport | null>(null);
  const [afterReport, setAfterReport] = useState<HealthReport | null>(null);

  // Preview playback controls
  const [playing, setPlaying] = useState(true);
  const [fps, setFps] = useState(10);
  const [loop, setLoop] = useState(true);
  const [onionSkin, setOnionSkin] = useState(false);
  const [showGroundLine, setShowGroundLine] = useState(true);
  const [sideBySide, setSideBySide] = useState(true);

  const [exportArtifacts, setExportArtifacts] = useState<ExportArtifacts | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  const getWorker = useCallback(() => {
    if (!workerRef.current) {
      workerRef.current = new SpriteWorkerClient();
    }
    return workerRef.current;
  }, []);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
    };
  }, []);

  const activeScoringBg = useMemo<[number, number, number] | null>(() => {
    if (bgOptions.mode === "keep" && hasNativeAlpha && !bgOptions.bgColorOverride) {
      return null;
    }
    return bgOptions.bgColorOverride ?? sampledColor;
  }, [bgOptions.mode, bgOptions.bgColorOverride, hasNativeAlpha, sampledColor]);

  const commitFrameChange = useCallback(
    async (nextFrames: FrameState[], autoAlign = false) => {
      setUndoStack((prev) => [...prev.slice(-29), frames]);
      setRedoStack([]);
      setExportArtifacts(null);
      setFrames(nextFrames);

      const worker = getWorker();
      const res = await worker.scoreAndAlign({
        frames: nextFrames,
        bgColor: activeScoringBg,
        autoAlign,
      });
      setFrames(res.frames);
      setAfterReport(res.afterReport);
    },
    [frames, activeScoringBg, getWorker],
  );

  const loadDecodedSheet = useCallback(
    async (
      name: string,
      decoded: { width: number; height: number; rgba: Uint8ClampedArray },
      explicitGrid?: { rows: number; cols: number },
      overrideBgOptions?: BgCleanOptions,
    ) => {
      setBusy(true);
      setErrorMsg(null);
      setExportArtifacts(null);
      if (decoded.width > 2048 || decoded.height > 2048) {
        setNoticeMsg(
          `Large sheet (${decoded.width}x${decoded.height}). Running cleanup in background worker.`,
        );
      } else {
        setNoticeMsg(null);
      }

      try {
        const opts = overrideBgOptions ?? bgOptions;
        const worker = getWorker();
        const res = await worker.processSheet({
          width: decoded.width,
          height: decoded.height,
          rgba: decoded.rgba,
          rows: explicitGrid?.rows,
          cols: explicitGrid?.cols,
          bgOptions: opts,
          autoAlign: true,
        });

        setRawSheet({ name, ...decoded });
        setRows(res.rows);
        setCols(res.cols);
        setHasNativeAlpha(res.hasNativeAlpha);
        setSampledColor(res.sampledColor);
        setFrames(res.frames);
        setUndoStack([]);
        setRedoStack([]);
        setActiveIndex(0);
        setBeforeReport(res.beforeReport);
        setAfterReport(res.afterReport);
        setPlaying(true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to process sprite sheet.");
      } finally {
        setBusy(false);
      }
    },
    [bgOptions, getWorker],
  );

  const handleFile = useCallback(
    async (file: File) => {
      setErrorMsg(null);
      if (file.type && file.type !== "image/png" && !file.name.toLowerCase().endsWith(".png")) {
        setErrorMsg(
          `Unsupported file "${file.name}". Please upload a PNG (.png) sprite sheet.`,
        );
        return;
      }
      if (!file.type && !file.name.toLowerCase().endsWith(".png")) {
        setErrorMsg(`Unsupported file "${file.name}". Please upload a PNG (.png) sprite sheet.`);
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setErrorMsg(
          `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Max supported size is 50 MB.`,
        );
        return;
      }
      try {
        const decoded = await decodeImageFileToRgba(file);
        await loadDecodedSheet(file.name, decoded);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Could not read PNG file.");
      }
    },
    [loadDecodedSheet],
  );

  const loadSample = useCallback(
    async (preset: SamplePreset = SAMPLE_PRESETS[0]) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        const response = await fetch(`${BASE_PATH}/samples/${preset.file}`);
        if (!response.ok) throw new Error("Sample sheet could not be loaded.");
        const blob = await response.blob();
        const decoded = await decodeImageFileToRgba(blob);
        await loadDecodedSheet(
          preset.file,
          decoded,
          { rows: preset.rows, cols: preset.cols },
          DEFAULT_BG_OPTIONS,
        );
        setBgOptions(DEFAULT_BG_OPTIONS);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to load sample sprite sheet.");
        setBusy(false);
      }
    },
    [loadDecodedSheet],
  );

  const handleGridChange = useCallback(
    async (nextRows: number, nextCols: number) => {
      const r = Math.max(1, Math.min(24, nextRows));
      const c = Math.max(1, Math.min(24, nextCols));
      setRows(r);
      setCols(c);
      if (!rawSheet) return;
      await loadDecodedSheet(rawSheet.name, rawSheet, { rows: r, cols: c });
    },
    [rawSheet, loadDecodedSheet],
  );

  const applyBgOptions = useCallback(
    async (nextOpts: BgCleanOptions) => {
      setBgOptions(nextOpts);
      setExportArtifacts(null);
      if (frames.length === 0) return;
      setBusy(true);
      try {
        const worker = getWorker();
        const res = await worker.recleanFrames({
          frames: frames.map((f) => ({
            id: f.id,
            sourceIndex: f.sourceIndex,
            width: f.width,
            height: f.height,
            raw: f.raw,
            offsetX: f.offsetX,
            offsetY: f.offsetY,
            inAir: f.inAir,
          })),
          bgOptions: nextOpts,
          sheetCornerColor: sampledColor,
          hasNativeAlpha,
          autoAlign: false,
        });
        setFrames(res.frames);
        setBeforeReport(res.beforeReport);
        setAfterReport(res.afterReport);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to re-clean background.");
      } finally {
        setBusy(false);
      }
    },
    [frames, sampledColor, hasNativeAlpha, getWorker],
  );

  const nudgeActive = useCallback(
    (dx: number, dy: number) => {
      if (!frames[activeIndex]) return;
      const next = frames.map((f, i) =>
        i === activeIndex ? { ...f, offsetX: f.offsetX + dx, offsetY: f.offsetY + dy } : f,
      );
      void commitFrameChange(next, false);
    },
    [frames, activeIndex, commitFrameChange],
  );

  const resetActiveNudge = useCallback(() => {
    const cur = frames[activeIndex];
    if (!cur || (cur.offsetX === 0 && cur.offsetY === 0)) return;
    const next = frames.map((f, i) =>
      i === activeIndex ? { ...f, offsetX: 0, offsetY: 0 } : f,
    );
    void commitFrameChange(next, false);
  }, [frames, activeIndex, commitFrameChange]);

  const toggleActiveInAir = useCallback(() => {
    if (!frames[activeIndex]) return;
    const next = frames.map((f, i) =>
      i === activeIndex ? { ...f, inAir: !f.inAir } : f,
    );
    void commitFrameChange(next, false);
  }, [frames, activeIndex, commitFrameChange]);

  const runAutoAlign = useCallback(() => {
    if (frames.length === 0) return;
    void commitFrameChange(frames, true);
  }, [frames, commitFrameChange]);

  const undo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, frames]);
    setExportArtifacts(null);
    setFrames(prev);
    setActiveIndex((idx) => Math.min(idx, Math.max(0, prev.length - 1)));
    const res = await getWorker().scoreAndAlign({
      frames: prev,
      bgColor: activeScoringBg,
      autoAlign: false,
    });
    setAfterReport(res.afterReport);
  }, [undoStack, frames, activeScoringBg, getWorker]);

  const redo = useCallback(async () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, frames]);
    setExportArtifacts(null);
    setFrames(next);
    setActiveIndex((idx) => Math.min(idx, Math.max(0, next.length - 1)));
    const res = await getWorker().scoreAndAlign({
      frames: next,
      bgColor: activeScoringBg,
      autoAlign: false,
    });
    setAfterReport(res.afterReport);
  }, [redoStack, frames, activeScoringBg, getWorker]);

  const moveFrame = useCallback(
    (delta: -1 | 1) => {
      const target = activeIndex + delta;
      if (target < 0 || target >= frames.length) return;
      const next = [...frames];
      const [item] = next.splice(activeIndex, 1);
      next.splice(target, 0, item);
      setActiveIndex(target);
      void commitFrameChange(next, false);
    },
    [activeIndex, frames, commitFrameChange],
  );

  const duplicateFrame = useCallback(() => {
    const cur = frames[activeIndex];
    if (!cur) return;
    const copy: FrameState = {
      ...cur,
      id: `${cur.id}-copy-${Date.now()}`,
      cleaned: new Uint8ClampedArray(cur.cleaned),
      raw: new Uint8ClampedArray(cur.raw),
    };
    const next = [...frames];
    next.splice(activeIndex + 1, 0, copy);
    setActiveIndex(activeIndex + 1);
    void commitFrameChange(next, false);
  }, [activeIndex, frames, commitFrameChange]);

  const deleteFrame = useCallback(() => {
    if (frames.length <= 1) return;
    const next = frames.filter((_, i) => i !== activeIndex);
    setActiveIndex((idx) => Math.min(idx, next.length - 1));
    void commitFrameChange(next, false);
  }, [activeIndex, frames, commitFrameChange]);

  const handleFixIssue = useCallback(
    async (issueId: HealthIssue["id"]) => {
      if (frames.length === 0) return;
      if (issueId === "leftover_background") {
        await applyBgOptions({
          ...bgOptions,
          mode: "flood",
          tolerance: Math.max(bgOptions.tolerance, 42),
          removeEnclosedGaps: true,
          removeSpill: true,
        });
      } else if (issueId === "feet_jitter") {
        runAutoAlign();
      } else if (issueId === "touches_edge") {
        const padded = padFramesMargin(frames, 4);
        await commitFrameChange(padded, false);
      } else if (issueId === "near_duplicates" && afterReport) {
        const toDrop = new Set(afterReport.stats.nearDuplicatePairs.map((p) => p[1]));
        const filtered = frames.filter((_, idx) => !toDrop.has(idx));
        if (filtered.length >= 1 && filtered.length < frames.length) {
          setActiveIndex(0);
          await commitFrameChange(filtered, false);
        }
      }
    },
    [frames, bgOptions, applyBgOptions, runAutoAlign, commitFrameChange, afterReport],
  );

  const handleBuildExports = useCallback(async () => {
    if (frames.length === 0 || !beforeReport || !afterReport) return;
    setExportBusy(true);
    setErrorMsg(null);
    try {
      const res = await getWorker().exportBundle({
        frames,
        cols,
        fps,
        beforeReport,
        afterReport,
      });
      setExportArtifacts({
        sheetPng: res.sheetPng,
        framesZip: res.framesZip,
        animatedGif: res.animatedGif,
        shareGif: res.shareGif,
        asepriteJson: res.asepriteJson,
        phaserSnippet: res.phaserSnippet,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExportBusy(false);
    }
  }, [frames, cols, fps, beforeReport, afterReport, getWorker]);

  // Playback timer
  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const ms = Math.max(30, Math.round(1000 / Math.max(1, fps)));
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => {
        if (prev + 1 < frames.length) return prev + 1;
        if (loop) return 0;
        setPlaying(false);
        return prev;
      });
    }, ms);
    return () => window.clearInterval(timer);
  }, [playing, fps, loop, frames.length]);

  // Keyboard shortcuts: arrows nudge 1px (Shift=10px), Space play/pause, Ctrl+Z undo, Ctrl+Y redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (frames.length === 0) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void redo();
        else void undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        void redo();
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        nudgeActive(-step, 0);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        nudgeActive(step, 0);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        nudgeActive(0, -step);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        nudgeActive(0, step);
      } else if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "[") {
        e.preventDefault();
        setPlaying(false);
        setActiveIndex((i) => (i - 1 + frames.length) % frames.length);
      } else if (e.key === "]") {
        e.preventDefault();
        setPlaying(false);
        setActiveIndex((i) => (i + 1) % frames.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [frames.length, nudgeActive, undo, redo]);

  const emptyIndices = useMemo(
    () => frames.map((f, i) => (f.empty ? i + 1 : -1)).filter((n) => n > 0),
    [frames],
  );

  const isDark = theme === "dark";
  const pageClass = isDark
    ? "bg-slate-950 text-slate-100"
    : "bg-slate-100 text-slate-900";
  const cardClass = isDark
    ? "bg-slate-900/70 border-slate-800"
    : "bg-white border-slate-200";
  const inputClass = isDark
    ? "bg-slate-950 border-slate-700 text-slate-100"
    : "bg-slate-50 border-slate-300 text-slate-900";
  const btnGhost = isDark
    ? "border-slate-700 bg-slate-800/80 hover:bg-slate-700 text-slate-100"
    : "border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900";

  const activeFrame = frames[activeIndex];

  return (
    <div className={`min-h-screen transition-colors ${pageClass}`}>
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {/* Header */}
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500 text-sm font-black text-slate-950">
                SD
              </span>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">SpriteDoctor</h1>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400">
                100% Client-Side · Zero Uploads
              </span>
              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-400">
                No API Key Needed
              </span>
            </div>
            <p className="mt-1 text-xs opacity-70 sm:text-sm">
              Fix messy AI sprite sheets into clean, feet-aligned, game-engine-ready animations in
              under one minute.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${btnGhost}`}
          >
            {isDark ? "Light Theme" : "Dark Theme"}
          </button>
        </header>

        {/* Hero Banner (shown before a sheet is loaded) */}
        {!rawSheet && (
          <section className={`mb-6 grid grid-cols-1 items-center gap-6 rounded-2xl border p-5 lg:grid-cols-12 ${cardClass}`}>
            <div className="space-y-3 lg:col-span-7">
              <span className="inline-block rounded-full bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-400">
                Built on Agent Sprite Forge (MIT)
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                Turn Raw AI Sprite Sheets into Clean, Aligned Game Loops
              </h2>
              <p className="text-sm leading-relaxed opacity-80">
                AI image tools often output solid magenta or green backdrops, enclosed gaps between
                arms, jittering feet, and frames touching cell borders. SpriteDoctor slices,
                flood-fills, aligns feet in exact whole pixels, scores sheet health from 0 to 100,
                and exports PNG, ZIP, GIF, and Aseprite JSON right inside your browser.
              </p>
              <div className="flex flex-wrap gap-2 pt-1 text-xs font-medium">
                <span className="rounded-lg border border-slate-700/60 bg-slate-800/50 px-2.5 py-1 text-slate-200">
                  Web Worker Speed
                </span>
                <span className="rounded-lg border border-slate-700/60 bg-slate-800/50 px-2.5 py-1 text-slate-200">
                  Whole-Pixel Safe
                </span>
                <span className="rounded-lg border border-slate-700/60 bg-slate-800/50 px-2.5 py-1 text-slate-200">
                  In-Air Jump Support
                </span>
                <span className="rounded-lg border border-slate-700/60 bg-slate-800/50 px-2.5 py-1 text-slate-200">
                  Aseprite + Phaser Ready
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-xl border border-slate-700/50 bg-slate-950 p-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${BASE_PATH}/showcase/knight-demo.gif`}
                  alt="SpriteDoctor before and after animated preview"
                  className="pixelated mx-auto max-h-56 w-full rounded object-contain"
                />
                <p className="mt-2 text-center text-[11px] text-slate-400">
                  Live sample: raw AI knight (55/100) cleaned and feet-aligned (92/100)
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Alerts */}
        {errorMsg && (
          <div
            role="alert"
            data-testid="error-alert"
            className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-sm text-rose-300"
          >
            <strong>Error:</strong> {errorMsg}
          </div>
        )}
        {noticeMsg && (
          <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
            {noticeMsg}
          </div>
        )}
        {emptyIndices.length > 0 && (
          <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
            <strong>Empty frame(s) detected:</strong> Frame{" "}
            {emptyIndices.map((n) => `#${n}`).join(", ")} contain no visible pixels. Adjust
            rows/columns or delete empty frames before exporting.
          </div>
        )}

        {/* Step 1: Upload / Dropzone */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          className={`mb-5 rounded-2xl border-2 border-dashed p-5 transition ${
            isDark
              ? "border-slate-700 bg-slate-900/50 hover:border-sky-500/60"
              : "border-slate-300 bg-white hover:border-sky-500"
          }`}
        >
          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider opacity-75">
                1. Drop a PNG Sprite Sheet
              </h2>
              <p className="mt-0.5 text-xs opacity-65">
                {rawSheet
                  ? `Loaded: ${rawSheet.name} (${rawSheet.width}×${rawSheet.height} px)`
                  : "Drag & drop a PNG here, browse from your device, or try the built-in sample."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                Choose PNG
              </button>
              <button
                type="button"
                onClick={() => void loadSample(SAMPLE_PRESETS[0])}
                disabled={busy}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${btnGhost}`}
              >
                {busy ? "Working..." : "Try a sample"}
              </button>
            </div>
          </div>

          {/* 3 Sample Preset Cards with thumbnails */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {SAMPLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={preset.testId}
                disabled={busy}
                onClick={() => void loadSample(preset)}
                className={`flex items-center gap-3 rounded-xl border p-2.5 text-left transition disabled:opacity-50 ${btnGhost}`}
              >
                <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-slate-700/40 bg-slate-950 p-0.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${BASE_PATH}/samples/${preset.file}`}
                    alt={preset.title}
                    className="pixelated h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold">{preset.title}</div>
                  <div className="truncate text-[11px] opacity-70">{preset.subtitle}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Main Studio Grid (shown once a sheet is loaded) */}
        {rawSheet && frames.length > 0 && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Column: Sheet Cut Lines + Clean & Align Controls */}
            <div className="space-y-4 lg:col-span-4">
              {/* Slice Controls */}
              <section className={`rounded-2xl border p-4 ${cardClass}`}>
                <h2 className="text-sm font-semibold uppercase tracking-wider opacity-75">
                  2. Slice Grid
                </h2>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <label className="text-xs font-medium">
                    Rows
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={rows}
                      aria-label="Rows"
                      onChange={(e) => void handleGridChange(Number(e.target.value) || 1, cols)}
                      className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm tabular-nums ${inputClass}`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Columns
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={cols}
                      aria-label="Columns"
                      onChange={(e) => void handleGridChange(rows, Number(e.target.value) || 1)}
                      className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-sm tabular-nums ${inputClass}`}
                    />
                  </label>
                </div>
                <div className="mt-3">
                  <SheetGridOverlay
                    width={rawSheet.width}
                    height={rawSheet.height}
                    rgba={rawSheet.rgba}
                    rows={rows}
                    cols={cols}
                    activeFrameIndex={activeIndex}
                    onSelectCell={(idx) => {
                      if (idx < frames.length) {
                        setPlaying(false);
                        setActiveIndex(idx);
                      }
                    }}
                  />
                </div>
              </section>

              {/* Clean Background */}
              <section className={`rounded-2xl border p-4 ${cardClass}`}>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold uppercase tracking-wider opacity-75">
                    Background Cleanup
                  </h2>
                  <span className="text-[11px] opacity-65">
                    {hasNativeAlpha && bgOptions.mode === "auto"
                      ? "Native alpha kept"
                      : `Corner ${rgbToHex(bgOptions.bgColorOverride ?? sampledColor)}`}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(["auto", "keep", "flood"] as BgCleanMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void applyBgOptions({ ...bgOptions, mode })}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize transition ${
                        bgOptions.mode === mode
                          ? "border-sky-400 bg-sky-500/20 text-sky-300"
                          : btnGhost
                      }`}
                    >
                      {mode === "keep" ? "Keep Alpha" : mode === "flood" ? "Flood Fill" : "Auto"}
                    </button>
                  ))}
                </div>

                <label className="mt-3 block text-xs font-medium">
                  <div className="flex justify-between">
                    <span>Tolerance</span>
                    <span className="tabular-nums opacity-75">{bgOptions.tolerance}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={120}
                    value={bgOptions.tolerance}
                    onChange={(e) =>
                      void applyBgOptions({ ...bgOptions, tolerance: Number(e.target.value) })
                    }
                    className="mt-1 w-full accent-sky-500"
                  />
                </label>

                <div className="mt-3 flex items-center gap-2 text-xs">
                  <span>Key colour:</span>
                  <input
                    type="color"
                    aria-label="Key colour"
                    value={rgbToHex(bgOptions.bgColorOverride ?? sampledColor)}
                    onChange={(e) => {
                      const rgb = hexToRgb(e.target.value);
                      if (rgb) void applyBgOptions({ ...bgOptions, bgColorOverride: rgb });
                    }}
                    className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  {bgOptions.bgColorOverride && (
                    <button
                      type="button"
                      onClick={() => void applyBgOptions({ ...bgOptions, bgColorOverride: null })}
                      className="text-[11px] text-sky-400 underline"
                    >
                      Reset to corner
                    </button>
                  )}
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={bgOptions.removeEnclosedGaps}
                      onChange={(e) =>
                        void applyBgOptions({
                          ...bgOptions,
                          removeEnclosedGaps: e.target.checked,
                        })
                      }
                      className="accent-sky-500"
                    />
                    Remove enclosed gaps (arms / legs)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={bgOptions.removeSpill}
                      onChange={(e) =>
                        void applyBgOptions({ ...bgOptions, removeSpill: e.target.checked })
                      }
                      className="accent-sky-500"
                    />
                    Remove colour spill
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={bgOptions.softenEdges}
                      onChange={(e) =>
                        void applyBgOptions({ ...bgOptions, softenEdges: e.target.checked })
                      }
                      className="accent-sky-500"
                    />
                    Soften outer edges
                  </label>
                </div>
              </section>

              {/* Align & Nudge */}
              <section className={`rounded-2xl border p-4 ${cardClass}`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold uppercase tracking-wider opacity-75">
                    Align &amp; Nudge (Frame #{activeIndex + 1})
                  </h2>
                  <button
                    type="button"
                    onClick={runAutoAlign}
                    className="rounded-lg bg-sky-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    Auto-Align Feet
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={Boolean(activeFrame?.inAir)}
                      onChange={toggleActiveInAir}
                      className="accent-amber-400"
                    />
                    In the air (skip ground pull)
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="font-mono opacity-75">
                      dx:{activeFrame?.offsetX ?? 0} dy:{activeFrame?.offsetY ?? 0}
                    </span>
                    <button
                      type="button"
                      onClick={resetActiveNudge}
                      disabled={!activeFrame || (activeFrame.offsetX === 0 && activeFrame.offsetY === 0)}
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold disabled:opacity-40 ${btnGhost}`}
                    >
                      Reset
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-1.5 text-xs">
                  <div />
                  <button
                    type="button"
                    onClick={() => nudgeActive(0, -1)}
                    className={`rounded-lg border py-1.5 font-semibold ${btnGhost}`}
                  >
                    Up (1px)
                  </button>
                  <div />
                  <button
                    type="button"
                    onClick={() => nudgeActive(-1, 0)}
                    className={`rounded-lg border py-1.5 font-semibold ${btnGhost}`}
                  >
                    Left
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeActive(0, 1)}
                    className={`rounded-lg border py-1.5 font-semibold ${btnGhost}`}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    onClick={() => nudgeActive(1, 0)}
                    className={`rounded-lg border py-1.5 font-semibold ${btnGhost}`}
                  >
                    Right
                  </button>
                </div>
                <p className="mt-2 text-[11px] opacity-65">
                  Tip: Arrow keys nudge 1 px, Shift + Arrow nudges 10 px.
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void undo()}
                    disabled={undoStack.length === 0}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${btnGhost}`}
                  >
                    Undo ({undoStack.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => void redo()}
                    disabled={redoStack.length === 0}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-40 ${btnGhost}`}
                  >
                    Redo ({redoStack.length})
                  </button>
                </div>
              </section>
            </div>

            {/* Right Column: Live Stage + Frame Strip + Health + Export */}
            <div className="space-y-4 lg:col-span-8">
              <section className={`rounded-2xl border p-4 ${cardClass}`}>
                {/* Preview toolbar */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPlaying((p) => !p)}
                      className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                    >
                      {playing ? "Pause" : "Play"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setActiveIndex((i) => (i - 1 + frames.length) % frames.length);
                      }}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${btnGhost}`}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setActiveIndex((i) => (i + 1) % frames.length);
                      }}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${btnGhost}`}
                    >
                      Next
                    </button>
                    <span className="ml-1 text-xs font-medium tabular-nums opacity-75">
                      {activeIndex + 1} / {frames.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label className="flex items-center gap-1.5">
                      <span>FPS: {fps}</span>
                      <input
                        type="range"
                        min={1}
                        max={30}
                        value={fps}
                        onChange={(e) => setFps(Number(e.target.value))}
                        className="w-20 accent-sky-500"
                      />
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={loop}
                        onChange={(e) => setLoop(e.target.checked)}
                        className="accent-sky-500"
                      />
                      Loop
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={onionSkin}
                        onChange={(e) => setOnionSkin(e.target.checked)}
                        className="accent-sky-500"
                      />
                      Onion skin
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={showGroundLine}
                        onChange={(e) => setShowGroundLine(e.target.checked)}
                        className="accent-sky-500"
                      />
                      Ground line
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={sideBySide}
                        onChange={(e) => setSideBySide(e.target.checked)}
                        className="accent-sky-500"
                      />
                      Before / After
                    </label>
                  </div>
                </div>

                {/* Backdrop switch */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="opacity-70">Backdrop:</span>
                    {(["checker", "light", "dark"] as PreviewBackdrop[]).map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setBackdrop(b)}
                        className={`rounded-md border px-2 py-0.5 capitalize ${
                          backdrop === b
                            ? "border-sky-400 bg-sky-500/20 text-sky-300"
                            : btnGhost
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>

                  {/* Frame order/edit actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => moveFrame(-1)}
                      disabled={activeIndex === 0}
                      className={`rounded-md border px-2 py-0.5 disabled:opacity-40 ${btnGhost}`}
                    >
                      Move ←
                    </button>
                    <button
                      type="button"
                      onClick={() => moveFrame(1)}
                      disabled={activeIndex >= frames.length - 1}
                      className={`rounded-md border px-2 py-0.5 disabled:opacity-40 ${btnGhost}`}
                    >
                      Move →
                    </button>
                    <button
                      type="button"
                      onClick={duplicateFrame}
                      className={`rounded-md border px-2 py-0.5 ${btnGhost}`}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={deleteFrame}
                      disabled={frames.length <= 1}
                      className={`rounded-md border px-2 py-0.5 text-rose-400 disabled:opacity-40 ${btnGhost}`}
                    >
                      Delete
                    </button>
                  </div>
                </div>

                <AnimationStage
                  frames={frames}
                  activeIndex={activeIndex}
                  backdrop={backdrop}
                  theme={theme}
                  onionSkin={onionSkin}
                  showGroundLine={showGroundLine}
                  sideBySide={sideBySide}
                />

                {/* Filmstrip */}
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                  {frames.map((frame, idx) => (
                    <FrameThumbnail
                      key={frame.id}
                      frame={frame}
                      index={idx}
                      active={idx === activeIndex}
                      backdrop={backdrop}
                      theme={theme}
                      onSelect={() => {
                        setPlaying(false);
                        setActiveIndex(idx);
                      }}
                    />
                  ))}
                </div>
              </section>

              <HealthPanel
                beforeReport={beforeReport}
                afterReport={afterReport}
                onJumpToFrame={(idx) => {
                  setPlaying(false);
                  setActiveIndex(idx);
                }}
                onFixIssue={(id) => void handleFixIssue(id)}
                isDark={isDark}
              />

              <ExportPanel
                artifacts={exportArtifacts}
                busy={exportBusy}
                onGenerateExports={() => void handleBuildExports()}
                isDark={isDark}
              />
            </div>
          </div>
        )}

        <ShowcaseSection isDark={isDark} />
      </div>
    </div>
  );
}
