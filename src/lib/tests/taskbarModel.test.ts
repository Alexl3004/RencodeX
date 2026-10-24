import { describe, it, expect } from "vitest";
import { taskbarState, taskbarKey, batchEndSignal, type TaskbarInput } from "#lib/taskbarModel";

const idle: TaskbarInput = {
  encoding: false, encodePaused: false, hasEncodeProgress: false, encodePercent: 0,
  extracting: false, extractPaused: false, hasExtractProgress: false, extractPercent: 0,
  holdError: false,
};
const make = (o: Partial<TaskbarInput>): TaskbarInput => ({ ...idle, ...o });

describe("taskbarState", () => {
  it("is hidden when nothing runs", () => {
    expect(taskbarState(idle)).toEqual({ status: "none" });
  });
  it("is indeterminate between start and the first progress event", () => {
    expect(taskbarState(make({ encoding: true }))).toEqual({ status: "indeterminate" });
  });
  it("shows rounded batch progress", () => {
    expect(taskbarState(make({ encoding: true, hasEncodeProgress: true, encodePercent: 41.6 })))
      .toEqual({ status: "normal", progress: 42 });
  });
  it("clamps out-of-range and non-finite values", () => {
    expect(taskbarState(make({ encoding: true, hasEncodeProgress: true, encodePercent: 140 })).progress).toBe(100);
    expect(taskbarState(make({ encoding: true, hasEncodeProgress: true, encodePercent: -3 })).progress).toBe(0);
    expect(taskbarState(make({ encoding: true, hasEncodeProgress: true, encodePercent: NaN })).progress).toBe(0);
  });
  it("keeps the progress when paused", () => {
    expect(taskbarState(make({ encoding: true, encodePaused: true, hasEncodeProgress: true, encodePercent: 30 })))
      .toEqual({ status: "paused", progress: 30 });
  });
  it("encoding wins over extraction", () => {
    const s = taskbarState(make({ encoding: true, hasEncodeProgress: true, encodePercent: 10, extracting: true, hasExtractProgress: true, extractPercent: 90 }));
    expect(s).toEqual({ status: "normal", progress: 10 });
  });
  it("shows extraction when only extraction runs", () => {
    expect(taskbarState(make({ extracting: true, hasExtractProgress: true, extractPercent: 50 })))
      .toEqual({ status: "normal", progress: 50 });
    expect(taskbarState(make({ extracting: true, extractPaused: true, hasExtractProgress: true, extractPercent: 50 })).status)
      .toBe("paused");
  });
  it("holds a full red bar after a failed batch, but a new run replaces it", () => {
    expect(taskbarState(make({ holdError: true }))).toEqual({ status: "error", progress: 100 });
    expect(taskbarState(make({ holdError: true, encoding: true })).status).toBe("indeterminate");
  });
});

describe("taskbarKey", () => {
  it("changes only when status or integer progress change", () => {
    expect(taskbarKey({ status: "normal", progress: 42 })).toBe(taskbarKey({ status: "normal", progress: 42 }));
    expect(taskbarKey({ status: "normal", progress: 42 })).not.toBe(taskbarKey({ status: "normal", progress: 43 }));
    expect(taskbarKey({ status: "paused", progress: 42 })).not.toBe(taskbarKey({ status: "normal", progress: 42 }));
    expect(taskbarKey({ status: "none" })).toBe("none:");
  });
});

describe("batchEndSignal", () => {
  it("does nothing when the window is focused", () => {
    expect(batchEndSignal({ wasCancelled: false, failedCount: 2 }, true)).toEqual({ flash: false, holdError: false });
  });
  it("does nothing when the user cancelled", () => {
    expect(batchEndSignal({ wasCancelled: true, failedCount: 0 }, false)).toEqual({ flash: false, holdError: false });
  });
  it("flashes in the background", () => {
    expect(batchEndSignal({ wasCancelled: false, failedCount: 0 }, false)).toEqual({ flash: true, holdError: false });
  });
  it("flashes and holds red when files failed", () => {
    expect(batchEndSignal({ wasCancelled: false, failedCount: 1 }, false)).toEqual({ flash: true, holdError: true });
  });
});
