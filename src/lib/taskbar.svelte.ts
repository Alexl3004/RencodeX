// taskbar.svelte.ts — mirrors encoding / extraction state on the Windows taskbar button:
// progress bar (normal / paused / indeterminate), red bar + flash when a batch ends with failures
// or successfully while the window is in the background.
// Single writer: every setProgressBar call goes through apply(). Errors are swallowed (outside Tauri,
// or capability missing) and reported once in the console.

import { getCurrentWindow, ProgressBarStatus, UserAttentionType } from "@tauri-apps/api/window";
import { encoder } from "#lib/stores/encoder.svelte";
import { computeTotalPercent, computeExtractPercent, summarize } from "#lib/stores/encoding/progressView";
import { taskbarState, taskbarKey, batchEndSignal, type TaskbarStatus } from "#lib/taskbarModel";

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
  let warned = false;
  let wasEncoding = false;

  const warn = (e: unknown) => {
    if (warned) return;
    warned = true;
    console.warn("[taskbar] indisponible :", e);
  };

  const onFocus = () => { holdError = false; };
  window.addEventListener("focus", onFocus);

  const stop = $effect.root(() => {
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
    window.removeEventListener("focus", onFocus);
    getCurrentWindow().setProgressBar({ status: ProgressBarStatus.None }).catch(() => {});
  };
}
