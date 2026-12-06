// taskbar.svelte.ts — mirrors encoding / extraction state on the Windows taskbar button and the window title:
// progress bar (normal / paused / indeterminate), red bar + flash when a batch ends with failures
// or successfully while the window is in the background.
// Single writer: every setProgressBar call goes through apply(). Errors are swallowed (outside Tauri,
// or capability missing) and reported once in the console.

import { invoke } from "@tauri-apps/api/core";
import { confirmCancelEncoding } from "#lib/actions/cancelEncoding";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow, ProgressBarStatus, UserAttentionType } from "@tauri-apps/api/window";
import { encoder } from "#lib/stores/encoder.svelte";
import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
import { computeTotalPercent, computeExtractPercent, summarize } from "#lib/stores/encoding/progressView";
import {
  taskbarState, taskbarKey, batchEndSignal, windowTitle, APP_TITLE, type TaskbarStatus,
  thumbControls, thumbKey, isThumbAction, type ThumbAction,
} from "#lib/taskbarModel";

const STATUS: Record<TaskbarStatus, ProgressBarStatus> = {
  none: ProgressBarStatus.None,
  normal: ProgressBarStatus.Normal,
  indeterminate: ProgressBarStatus.Indeterminate,
  paused: ProgressBarStatus.Paused,
  error: ProgressBarStatus.Error,
};

export function startTaskbarSync(): () => void {
  let holdError = $state(false);
  let lastKey = "none:";
  let lastTitle = APP_TITLE;
  let warned = false;
  let wasEncoding = false;

  const warn = (e: unknown) => {
    if (warned) return;
    warned = true;
    console.warn("[taskbar] indisponible :", e);
  };

  const onFocus = () => { holdError = false; };
  window.addEventListener("focus", onFocus);

  // Thumbnail toolbar: clicks come back as `taskbar-action` and go through the same store calls as the UI buttons.
  const runThumbAction: Record<ThumbAction, () => unknown> = {
    pause: () => encoder.pauseEncoding(),
    resume: () => encoder.resumeEncoding(),
    skip: () => encoder.skipEncoding(),
    cancel: () => confirmCancelEncoding(),
  };
  let stopped = false;
  let unlistenThumb: UnlistenFn | null = null;
  listen<string>("taskbar-action", (e) => {
    if (isThumbAction(e.payload)) void runThumbAction[e.payload]();
  })
    .then((u) => { if (stopped) u(); else unlistenThumb = u; })
    .catch(warn);
  let lastThumb = "";

  const stop = $effect.root(() => {
    // Thumbnail toolbar buttons (Pause / Reprendre, Passer, Annuler), hidden outside an encode batch.
    $effect(() => {
      const controls = thumbControls({
        encoding: encoder.encoding,
        paused: encoder.paused,
        fileTotal: encoder.progress?.file_total ?? 0,
      });
      const key = thumbKey(controls);
      if (key === lastThumb) return;
      lastThumb = key;
      invoke("set_taskbar_controls", { controls }).catch(warn);
    });

    // Progress bar.
    $effect(() => {
      const state = taskbarState({
        encoding: encoder.encoding,
        encodePaused: encoder.paused,
        hasEncodeProgress: encoder.progress !== null,
        encodePercent: computeTotalPercent(encoder.progress),
        extracting: encoder.extractingSubs,
        extractPaused: encoder.extractPaused,
        hasExtractProgress: encoder.subExtractProgress !== null,
        extractPercent: computeExtractPercent(encoder.subExtractProgress),
        holdError,
      });
      const key = taskbarKey(state);
      if (key === lastKey) return;
      lastKey = key;
      getCurrentWindow()
        .setProgressBar({ status: STATUS[state.status], progress: state.progress })
        .catch(warn);
    });

    // Window title: « 42 % · 12 min — RenCodeX » (seen in the taskbar thumbnail and Alt+Tab when minimised).
    $effect(() => {
      const p = encoder.progress;
      const encoding = encoder.encoding;
      const state = taskbarState({
        encoding,
        encodePaused: encoder.paused,
        hasEncodeProgress: p !== null,
        encodePercent: computeTotalPercent(p),
        extracting: encoder.extractingSubs,
        extractPaused: encoder.extractPaused,
        hasExtractProgress: encoder.subExtractProgress !== null,
        extractPercent: computeExtractPercent(encoder.subExtractProgress),
        holdError: false,
      });
      const remaining = p ? (p.remaining_total > 0 ? p.remaining_total : p.remaining_file) : 0;
      const title = windowTitle({ state, encoding, remainingSecs: remaining, review: !!startRecapUi.current });
      if (title === lastTitle) return;
      lastTitle = title;
      document.title = title;
      getCurrentWindow().setTitle(title).catch(warn);
    });

    // End of batch: the summary is set before `encoding` goes back to false.
    $effect(() => {
      const now = encoder.encoding;
      const summary = encoder.summary;
      if (wasEncoding && !now && summary) {
        const view = summarize(summary);
        const signal = batchEndSignal(
          { wasCancelled: view.wasCancelled, failedCount: view.failed.length },
          document.hasFocus(),
        );
        holdError = signal.holdError;
        if (signal.flash) {
          getCurrentWindow().requestUserAttention(UserAttentionType.Informational).catch(warn);
        }
      }
      wasEncoding = now;
    });
  });

  return () => {
    stop();
    stopped = true;
    unlistenThumb?.();
    invoke("set_taskbar_controls", { controls: thumbControls({ encoding: false, paused: false, fileTotal: 0 }) }).catch(() => {});
    window.removeEventListener("focus", onFocus);
    getCurrentWindow().setProgressBar({ status: ProgressBarStatus.None }).catch(() => {});
    document.title = APP_TITLE;
    getCurrentWindow().setTitle(APP_TITLE).catch(() => {});
  };
}
