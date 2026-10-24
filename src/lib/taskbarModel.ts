// taskbarModel.ts — pure model for the Windows taskbar button (progress bar + attention flash).
// No Tauri, no store: taskbar.svelte.ts feeds it and applies the result.

export type TaskbarStatus = "none" | "normal" | "indeterminate" | "paused" | "error";

export interface TaskbarState {
  status: TaskbarStatus;
  /** Integer 0–100. Absent for "none" and "indeterminate". */
  progress?: number;
}

export interface TaskbarInput {
  encoding: boolean;
  encodePaused: boolean;
  /** An encode-progress event has been received for the current file. */
  hasEncodeProgress: boolean;
  /** Overall batch progress, 0–100. */
  encodePercent: number;
  extracting: boolean;
  extractPaused: boolean;
  hasExtractProgress: boolean;
  extractPercent: number;
  /** Batch finished with failures while the window was in the background: keep a full red bar until focus. */
  holdError: boolean;
}

const clampPercent = (v: number): number => Math.round(Math.min(100, Math.max(0, Number.isFinite(v) ? v : 0)));

function running(active: boolean, paused: boolean, hasProgress: boolean, percent: number): TaskbarState | null {
  if (!active) return null;
  if (paused) return { status: "paused", progress: clampPercent(percent) };
  if (!hasProgress) return { status: "indeterminate" };
  return { status: "normal", progress: clampPercent(percent) };
}

/** What the taskbar button should show. Encoding wins over subtitle extraction. */
export function taskbarState(i: TaskbarInput): TaskbarState {
  return (
    running(i.encoding, i.encodePaused, i.hasEncodeProgress, i.encodePercent) ??
    running(i.extracting, i.extractPaused, i.hasExtractProgress, i.extractPercent) ??
    (i.holdError ? { status: "error", progress: 100 } : { status: "none" })
  );
}

/** Stable key used to skip redundant calls (progress events arrive many times per second). */
export function taskbarKey(s: TaskbarState): string {
  return `${s.status}:${s.progress ?? ""}`;
}

export interface BatchEnd {
  /** Every file was cancelled: the user asked for it, nothing to signal. */
  wasCancelled: boolean;
  failedCount: number;
}

export interface BatchEndSignal {
  /** Flash the taskbar button (only worth it when the window is not focused). */
  flash: boolean;
  /** Keep a full red bar until the user comes back. */
  holdError: boolean;
}

export function batchEndSignal(end: BatchEnd, windowFocused: boolean): BatchEndSignal {
  if (end.wasCancelled || windowFocused) return { flash: false, holdError: false };
  return { flash: true, holdError: end.failedCount > 0 };
}
