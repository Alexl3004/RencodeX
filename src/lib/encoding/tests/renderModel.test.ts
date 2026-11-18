import { describe, expect, it } from "vitest";
import { bilan, doneRatio, estimateOutputMb, rowState, rowTime, shortSecs } from "../renderModel";
import type { TimelineBlock } from "../batchTimeline";

const done = (p: string, o: number, e: number, verify?: string) =>
  ({ path: p, status: "done" as const, size_mb: o, result: { original_mb: o, encoded_mb: e, encode_secs: 230, verify: verify ? { status: verify } : null } });
const wait = (p: string, mb: number) => ({ path: p, status: "ready" as const, size_mb: mb });
const block = (o: Partial<TimelineBlock>): TimelineBlock =>
  ({ path: "a", label: "E01", name: "a", state: "next", frac: 0.1, progress: 0, gain: null, startMs: null, endMs: null, ...o });

describe("renderModel", () => {
  it("estime la taille d'après les terminés, jamais sans", () => {
    const files = [done("a", 200, 180), done("b", 300, 270), wait("c", 100)];
    expect(doneRatio(files)).toBeCloseTo(0.9, 5);
    expect(estimateOutputMb(100, doneRatio(files))).toBeCloseTo(90, 5);
    expect(doneRatio([wait("c", 100)])).toBeNull();
    expect(estimateOutputMb(100, null)).toBeNull();
  });

  it("fait le bilan du lot", () => {
    const b = bilan([done("a", 200, 180), done("b", 300, 270), wait("c", 100), { path: "d", status: "error", size_mb: 50 }]);
    expect(b).toMatchObject({ done: 2, total: 4, failed: 1, savedMb: 50 });
    expect(b.savedPct).toBeCloseTo(10, 5);
    expect(b.outputMb).toBeCloseTo(450 + 90, 5);
    expect(bilan([wait("c", 100)]).outputMb).toBeNull();
  });

  it("libellés d'état et de temps", () => {
    expect(rowState(block({ state: "done" }), done("a", 1, 1, "ok"), false).text).toBe("Terminé · vérifié");
    expect(rowState(block({ state: "run", progress: 0.46 }), wait("a", 1), true)).toEqual({ text: "En pause · 46 %", tone: "warn" });
    const at = new Date(2026, 10, 18, 23, 16).getTime();
    expect(rowState(block({ startMs: at }), wait("a", 1), false).text).toBe("vers 23:16");
    expect(rowTime(block({ startMs: at, endMs: at + 235_000 }), wait("a", 1))).toBe("≈ 3 min 55");
    expect(shortSecs(45)).toBe("45 s");
    expect(shortSecs(3720)).toBe("1 h 02");
  });
});
