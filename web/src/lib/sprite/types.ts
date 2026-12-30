export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface GridSpec {
  rows: number;
  cols: number;
}

export interface GridGuess {
  rows: number;
  cols: number;
  confidence: number;
  cellWidth: number;
  cellHeight: number;
}

export type BgCleanMode = "auto" | "keep" | "flood";

export interface BgCleanOptions {
  mode: BgCleanMode;
  tolerance: number;
  removeEnclosedGaps: boolean;
  softenEdges: boolean;
  removeSpill: boolean;
  bgColorOverride?: [number, number, number] | null;
}

export const DEFAULT_BG_OPTIONS: BgCleanOptions = {
  mode: "auto",
  tolerance: 36,
  removeEnclosedGaps: true,
  softenEdges: false,
  removeSpill: true,
  bgColorOverride: null,
};

export interface FrameAnchor {
  footX: number;
  footY: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  opaqueCount: number;
}

export interface FrameState {
  id: string;
  sourceIndex: number;
  width: number;
  height: number;
  /** Cleaned (or kept) RGBA pixels before alignment offset is applied. */
  cleaned: Uint8ClampedArray;
  /** Raw sliced RGBA pixels before background cleaning (for before/after comparison). */
  raw: Uint8ClampedArray;
  /** Whole-pixel offset applied during alignment & manual nudging. */
  offsetX: number;
  offsetY: number;
  /** When true, auto-align leaves vertical Y untouched (jump/airborne frames). */
  inAir: boolean;
  /** Whether frame has zero visible pixels. */
  empty: boolean;
}

export interface HealthIssue {
  id:
    | "leftover_background"
    | "feet_jitter"
    | "size_changes"
    | "touches_edge"
    | "near_duplicates";
  label: string;
  penalty: number;
  maxPenalty: number;
  detail: string;
  affectedFrames: number[];
  fixable: boolean;
}

export interface HealthReport {
  score: number;
  disclaimer: string;
  issues: HealthIssue[];
  stats: {
    leftoverBgShare: number;
    feetJitterRatio: number;
    feetStdDevPx: number;
    sizeChangeRatio: number;
    heightStdDevPx: number;
    meanHeightPx: number;
    edgeTouchCount: number;
    nearDuplicatePairs: [number, number][];
    evaluatedGroundFrames: number;
  };
}

export type PreviewBackdrop = "checker" | "light" | "dark";
export type ThemeMode = "dark" | "light";
