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

// ─── Window title ─────────────────────────────────────────────────────────────
// « 42 % · 12 min — RenCodeX » while a batch runs: the taskbar thumbnail and Alt+Tab show it even when the
// window is minimised. Minute precision so the title (and the native call) changes at most once a minute
// per percent step, not on every progress event.

export const APP_TITLE = "RenCodeX";

export interface TitleInput {
  state: TaskbarState;
  /** Encoding (true) or subtitle extraction (false) when the state is a running one. */
  encoding: boolean;
  /** Seconds left for the whole batch; ≤ 0 or non-finite = unknown. */
  remainingSecs: number;
  /** The pre-encode review is open (the batch is « running » but waits for confirmation). */
  review?: boolean;
}

/** « 12 min », « 1 h 05 », « < 1 min » ; null when unknown. */
export function shortRemaining(secs: number): string | null {
  if (!Number.isFinite(secs) || secs <= 0) return null;
  const min = Math.ceil(secs / 60);
  if (secs < 60) return "< 1 min";
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}

export function windowTitle({ state, encoding, remainingSecs, review }: TitleInput): string {
  if (review) return `Revue du lot — ${APP_TITLE}`;
  const pct = state.progress !== undefined ? `${state.progress} %` : null;
  const parts: string[] = [];
  switch (state.status) {
    case "normal": {
      if (!encoding) parts.push("Extraction");
      if (pct) parts.push(pct);
      const left = encoding ? shortRemaining(remainingSecs) : null;
      if (left) parts.push(left);
      break;
    }
    case "paused":
      parts.push("En pause");
      if (pct) parts.push(pct);
      break;
    case "indeterminate":
      parts.push(encoding ? "Démarrage…" : "Extraction…");
      break;
    default:
      return APP_TITLE;
  }
  return `${parts.join(" · ")} — ${APP_TITLE}`;
}

// ─── Thumbnail toolbar (Pause / Skip / Cancel under the taskbar preview) ─────

/** State sent to the `set_taskbar_controls` command (see src-tauri/src/services/taskbar.rs). */
export interface ThumbControls {
  /** Buttons shown: an encode batch is running. */
  visible: boolean;
  paused: boolean;
  /** Same rule as the in-app « Passer » button: not paused, and a next file exists. */
  canSkip: boolean;
}

export type ThumbAction = "pause" | "resume" | "skip" | "cancel";

export function thumbControls(i: { encoding: boolean; paused: boolean; fileTotal: number }): ThumbControls {
  return {
    visible: i.encoding,
    paused: i.encoding && i.paused,
    canSkip: i.encoding && !i.paused && i.fileTotal >= 2,
  };
}

export const thumbKey = (c: ThumbControls): string => `${+c.visible}${+c.paused}${+c.canSkip}`;

export const isThumbAction = (v: unknown): v is ThumbAction =>
  v === "pause" || v === "resume" || v === "skip" || v === "cancel";
