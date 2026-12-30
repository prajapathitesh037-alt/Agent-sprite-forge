"use client";

import React, { useState } from "react";

export interface ExportArtifacts {
  sheetPng: Uint8Array;
  framesZip: Uint8Array;
  animatedGif: Uint8Array;
  shareGif: Uint8Array;
  asepriteJson: string;
  phaserSnippet: string;
}

interface ExportPanelProps {
  artifacts: ExportArtifacts | null;
  busy: boolean;
  onGenerateExports: () => void;
  isDark: boolean;
}

function triggerDownload(bytes: Uint8Array | string, filename: string, mime: string) {
  const blobPart: BlobPart =
    typeof bytes === "string"
      ? bytes
      : new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) as BlobPart;
  const blob = new Blob([blobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportPanel({
  artifacts,
  busy,
  onGenerateExports,
  isDark,
}: ExportPanelProps) {
  const [copiedPhaser, setCopiedPhaser] = useState(false);
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);

  const cardBg = isDark ? "bg-slate-900/70 border-slate-800" : "bg-white border-slate-200";
  const btnSecondary = isDark
    ? "bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700"
    : "bg-slate-100 hover:bg-slate-200 text-slate-900 border-slate-300";

  const copyPhaser = async () => {
    if (!artifacts) return;
    await navigator.clipboard.writeText(artifacts.phaserSnippet);
    setCopiedPhaser(true);
    setTimeout(() => setCopiedPhaser(false), 1800);
  };

  const toggleSharePreview = () => {
    if (!artifacts) return;
    if (sharePreviewUrl) {
      URL.revokeObjectURL(sharePreviewUrl);
      setSharePreviewUrl(null);
      return;
    }
    const copy = new Uint8Array(artifacts.shareGif);
    const blob = new Blob([copy], { type: "image/gif" });
    setSharePreviewUrl(URL.createObjectURL(blob));
  };

  return (
    <section className={`rounded-2xl border p-4 ${cardBg}`} aria-label="Export">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider opacity-75">
            3. Export Engine-Ready Assets
          </h2>
          <p className="mt-0.5 text-xs opacity-65">
            100% browser-built in a Web Worker. Zero server uploads.
          </p>
        </div>

        <button
          type="button"
          onClick={onGenerateExports}
          disabled={busy}
          data-testid="build-exports-btn"
          className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
        >
          {busy ? "Building..." : artifacts ? "Rebuild Exports" : "Build All Exports"}
        </button>
      </div>

      {artifacts && (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              type="button"
              data-testid="download-sheet-png"
              onClick={() =>
                triggerDownload(artifacts.sheetPng, "spritedoctor-sheet.png", "image/png")
              }
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${btnSecondary}`}
            >
              Cleaned PNG Sheet
            </button>
            <button
              type="button"
              data-testid="download-frames-zip"
              onClick={() =>
                triggerDownload(artifacts.framesZip, "spritedoctor-frames.zip", "application/zip")
              }
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${btnSecondary}`}
            >
              Frames ZIP
            </button>
            <button
              type="button"
              data-testid="download-animated-gif"
              onClick={() =>
                triggerDownload(artifacts.animatedGif, "spritedoctor-anim.gif", "image/gif")
              }
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${btnSecondary}`}
            >
              Animated GIF
            </button>
            <button
              type="button"
              data-testid="download-aseprite-json"
              onClick={() =>
                triggerDownload(
                  artifacts.asepriteJson,
                  "spritedoctor-sheet.json",
                  "application/json",
                )
              }
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${btnSecondary}`}
            >
              Aseprite JSON
            </button>
            <button
              type="button"
              data-testid="download-share-gif"
              onClick={() =>
                triggerDownload(artifacts.shareGif, "spritedoctor-share.gif", "image/gif")
              }
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${btnSecondary}`}
            >
              Share Card GIF
            </button>
            <button
              type="button"
              onClick={toggleSharePreview}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${btnSecondary}`}
            >
              {sharePreviewUrl ? "Hide Share Preview" : "Preview Share GIF"}
            </button>
          </div>

          {sharePreviewUrl && (
            <div className="rounded-xl border border-slate-700/50 bg-slate-950/60 p-3 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={sharePreviewUrl}
                alt="Before and After Share GIF"
                className="pixelated mx-auto max-h-56 rounded"
              />
            </div>
          )}

          <div className="rounded-xl border border-slate-700/40 bg-slate-950/70 p-3 text-slate-100">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-sky-300">
                Phaser 3 Loader Snippet
              </span>
              <button
                type="button"
                onClick={copyPhaser}
                className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-700"
              >
                {copiedPhaser ? "Copied!" : "Copy"}
              </button>
            </div>
            <pre className="overflow-x-auto text-[11px] leading-relaxed text-slate-300">
              <code>{artifacts.phaserSnippet}</code>
            </pre>
          </div>
        </div>
      )}
    </section>
  );
}
