"use client";

import React from "react";
import type { HealthIssue, HealthReport } from "@/lib/sprite";

interface HealthPanelProps {
  beforeReport: HealthReport | null;
  afterReport: HealthReport | null;
  onJumpToFrame: (frameIndex: number) => void;
  onFixIssue: (issueId: HealthIssue["id"]) => void;
  isDark: boolean;
}

function scoreColor(score: number): string {
  if (score >= 85) return "text-emerald-400";
  if (score >= 65) return "text-amber-400";
  return "text-rose-400";
}

export function HealthPanel({
  beforeReport,
  afterReport,
  onJumpToFrame,
  onFixIssue,
  isDark,
}: HealthPanelProps) {
  if (!afterReport) return null;

  const cardBg = isDark ? "bg-slate-900/70 border-slate-800" : "bg-white border-slate-200";
  const subBg = isDark ? "bg-slate-950/60 border-slate-800/80" : "bg-slate-50 border-slate-200";

  return (
    <section className={`rounded-2xl border p-4 ${cardBg}`} aria-label="Sprite Health Score">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider opacity-75">
            Sprite Health Score
          </h2>
          <p className="mt-0.5 text-xs opacity-65">{afterReport.disclaimer}</p>
        </div>

        <div className="flex items-baseline gap-2">
          {beforeReport && beforeReport.score !== afterReport.score && (
            <span className="text-sm font-medium line-through opacity-50">
              {beforeReport.score}
            </span>
          )}
          <span
            data-testid="health-score-value"
            className={`text-3xl font-bold tabular-nums ${scoreColor(afterReport.score)}`}
          >
            {afterReport.score}
          </span>
          <span className="text-sm opacity-60">/ 100</span>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        {afterReport.issues.map((issue) => {
          const clean = issue.penalty === 0;
          return (
            <div
              key={issue.id}
              className={`flex flex-col gap-1.5 rounded-xl border px-3 py-2 text-xs ${subBg}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block h-2 w-2 rounded-full ${
                      clean ? "bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                  <span className="font-semibold">{issue.label}</span>
                  <span className="opacity-65">
                    (-{issue.penalty} / {issue.maxPenalty})
                  </span>
                </div>

                {issue.fixable && (
                  <button
                    type="button"
                    onClick={() => onFixIssue(issue.id)}
                    className="rounded-md bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
                  >
                    Fix
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 opacity-80">
                <span>{issue.detail}</span>
                {issue.affectedFrames.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="opacity-65">Frames:</span>
                    {issue.affectedFrames.map((fi) => (
                      <button
                        key={fi}
                        type="button"
                        onClick={() => onJumpToFrame(fi)}
                        className="rounded bg-slate-700/40 px-1.5 py-0.5 font-mono text-[11px] hover:bg-sky-500/30"
                      >
                        #{fi + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
