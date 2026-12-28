import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: { cmd: string; path?: string }[] = [];
let finish: ((complete: boolean) => void) | null = null;
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args?: { path?: string }) => {
    calls.push({ cmd, path: args?.path });
    if (cmd === "prepare_audio_peaks") return new Promise((r) => { finish = r; });
    if (cmd === "cancel_prepare_audio_peaks") finish?.(false);
    return Promise.resolve();
  }),
}));

import { MAX_FILES, createWavePrefetch, nextToPrepare } from "../wavePrefetch";

const f = (path: string, audioCount = 1) => ({ path, audioCount });
const prepared = () => calls.filter((c) => c.cmd === "prepare_audio_peaks").map((c) => c.path);

describe("nextToPrepare", () => {
  it("fichier regardé d'abord, puis l'ordre de la file", () => {
    const files = [f("a"), f("b"), f("muet", 0), f("\\\\nas\\c")];
    expect(nextToPrepare(files, "b", new Set())?.path).toBe("b");
    expect(nextToPrepare(files, "b", new Set(["b"]))?.path).toBe("a");
    expect(nextToPrepare(files, null, new Set(["a", "b"]))).toBeNull();
  });
  it("s'arrête au plafond", () => {
    expect(nextToPrepare([f("z")], null, new Set(Array.from({ length: MAX_FILES }, (_, i) => `f${i}`)))).toBeNull();
  });
});

describe("createWavePrefetch", () => {
  beforeEach(() => { vi.useFakeTimers(); calls.length = 0; finish = null; });
  afterEach(() => { vi.useRealTimers(); });

  it("un fichier à la fois, interrompu hors du calme puis repris", async () => {
    const p = createWavePrefetch();
    const files = [f("a"), f("b")];
    p.update({ files, focused: null, idle: true });
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls[0].cmd).toBe("warm_preview");
    expect(prepared()).toEqual(["a"]);
    finish?.(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(prepared()).toEqual(["a", "b"]);

    p.update({ files: [], focused: null, idle: false });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.at(-1)?.cmd).toBe("cancel_prepare_audio_peaks");
    expect(prepared()).toEqual(["a", "b"]);

    p.update({ files, focused: null, idle: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(prepared()).toEqual(["a", "b", "b"]);
    expect(calls.filter((c) => c.cmd === "warm_preview")).toHaveLength(1);
  });
});
