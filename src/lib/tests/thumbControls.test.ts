import { describe, expect, it } from "vitest";
import { isThumbAction, thumbControls, thumbKey } from "#lib/taskbarModel";

describe("thumbControls", () => {
  it("hides everything outside an encode batch", () => {
    expect(thumbControls({ encoding: false, paused: true, fileTotal: 5 })).toEqual({
      visible: false, paused: false, canSkip: false,
    });
  });

  it("allows skipping only when running with a next file", () => {
    expect(thumbControls({ encoding: true, paused: false, fileTotal: 3 }).canSkip).toBe(true);
    expect(thumbControls({ encoding: true, paused: false, fileTotal: 1 }).canSkip).toBe(false);
    expect(thumbControls({ encoding: true, paused: true, fileTotal: 3 })).toEqual({
      visible: true, paused: true, canSkip: false,
    });
  });

  it("keys change only when a button changes", () => {
    const a = thumbControls({ encoding: true, paused: false, fileTotal: 3 });
    const b = thumbControls({ encoding: true, paused: false, fileTotal: 7 });
    expect(thumbKey(a)).toBe(thumbKey(b));
    expect(thumbKey(a)).not.toBe(thumbKey({ ...a, paused: true }));
  });
});

describe("isThumbAction", () => {
  it("accepts the four backend actions only", () => {
    for (const a of ["pause", "resume", "skip", "cancel"]) expect(isThumbAction(a)).toBe(true);
    expect(isThumbAction("stop")).toBe(false);
    expect(isThumbAction(1)).toBe(false);
  });
});
