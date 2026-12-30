import type { WorkerRequest, WorkerResponse } from "../workers/sprite.worker";
import type { BgCleanOptions, FrameState, HealthReport } from "./sprite";

type Pending = {
  resolve: (value: WorkerResponse) => void;
  reject: (reason: Error) => void;
};

type WorkerRequestPayload =
  | Omit<Extract<WorkerRequest, { type: "processSheet" }>, "id">
  | Omit<Extract<WorkerRequest, { type: "recleanFrames" }>, "id">
  | Omit<Extract<WorkerRequest, { type: "scoreAndAlign" }>, "id">
  | Omit<Extract<WorkerRequest, { type: "exportBundle" }>, "id">;

type OkWorkerResponse = Extract<WorkerResponse, { ok: true }>;

export class SpriteWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL("../workers/sprite.worker.ts", import.meta.url));
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        if (!res.ok) {
          entry.reject(new Error(res.error));
        } else {
          entry.resolve(res);
        }
      };
      this.worker.onerror = (err) => {
        const error = new Error(err.message || "Sprite worker crashed");
        for (const entry of this.pending.values()) entry.reject(error);
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private call<T extends OkWorkerResponse["type"]>(
    payload: WorkerRequestPayload,
  ): Promise<Extract<OkWorkerResponse, { type: T }>> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: (res) => resolve(res as Extract<OkWorkerResponse, { type: T }>),
        reject,
      });
      worker.postMessage({ ...payload, id } as WorkerRequest);
    });
  }

  processSheet(params: {
    width: number;
    height: number;
    rgba: Uint8ClampedArray;
    rows?: number;
    cols?: number;
    bgOptions: BgCleanOptions;
    autoAlign: boolean;
  }) {
    return this.call<"processSheet">({ type: "processSheet", ...params });
  }

  recleanFrames(params: {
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
  }) {
    return this.call<"recleanFrames">({ type: "recleanFrames", ...params });
  }

  scoreAndAlign(params: {
    frames: FrameState[];
    bgColor: [number, number, number] | null;
    autoAlign: boolean;
  }) {
    return this.call<"scoreAndAlign">({ type: "scoreAndAlign", ...params });
  }

  exportBundle(params: {
    frames: FrameState[];
    cols: number;
    fps: number;
    beforeReport: HealthReport;
    afterReport: HealthReport;
  }) {
    return this.call<"exportBundle">({ type: "exportBundle", ...params });
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
