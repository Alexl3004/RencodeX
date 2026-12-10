import { describe, expect, it } from "vitest";
import { bilan, bilanVerdict, dirOf, doneRatio, outputFolder, estimateOutputMb, rowControls, rowDestination, rowState, rowTime, shortSecs } from "../renderModel";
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

  it("verdict du bilan", () => {
    const c = { total: 13, okCount: 11, warningCount: 1, errorCount: 1, skippedCount: 0, cancelledCount: 0 };
    expect(bilanVerdict(c)).toEqual({ tone: "err", kicker: "Lot terminé · 2 points à voir", title: "12 fichiers encodés sur 13" });
    expect(bilanVerdict({ ...c, okCount: 13, warningCount: 0, errorCount: 0 })).toEqual({ tone: "ok", kicker: "Lot terminé sans anomalie", title: "13 fichiers encodés" });
    expect(bilanVerdict({ ...c, okCount: 0, warningCount: 0, errorCount: 0, cancelledCount: 13 }).kicker).toBe("Lot annulé");
    expect(bilanVerdict({ ...c, okCount: 0, warningCount: 0, errorCount: 0, cancelledCount: 13 }).title).toBe("Aucun fichier encodé");
  });

  it("dossier de sortie commun", () => {
    expect(outputFolder(["D:\\A\\S1\\e1.mkv", "D:\\A\\S1\\e2.mkv"])).toEqual({ dir: "D:\\A\\S1", multiple: false });
    expect(outputFolder(["D:\\A\\S1\\e1.mkv", "D:\\A\\S2\\e2.mkv"])).toEqual({ dir: "D:\\A", multiple: true });
    expect(outputFolder([])).toBeNull();
  });

  it("contrôles : vérification et score des terminés seulement", () => {
    const d = block({ state: "done" });
    expect(rowControls(d, { result: { verify: { status: "ok" }, quality_metric: "vmaf", quality_score: 95.24 } }))
      .toEqual({ text: "OK · VMAF 95,2", tone: "ok" });
    expect(rowControls(d, { result: { verify: { status: "failed" } } })).toEqual({ text: "Échec", tone: "err" });
    expect(rowControls(d, { result: { quality_metric: "ssim", quality_score: 0.9876 } })).toEqual({ text: "SSIM 0,988", tone: "muted" });
    expect(rowControls(d, { result: {} })).toBeNull();
    expect(rowControls(block({ state: "run" }), { result: { verify: { status: "ok" } } })).toBeNull();
  });

  it("destination : dossier réel une fois terminé, sinon prévu (bibliothèque ou sortie)", () => {
    expect(dirOf("C:\\Bib\\Dark\\e1.mkv")).toBe("C:\\Bib\\Dark");
    expect(rowDestination(block({ state: "done" }), { result: { output_path: "C:\\Bib\\Dark\\e1.mkv" } }, "X", "D:\\Out"))
      .toEqual({ dir: "C:\\Bib\\Dark", exact: true });
    expect(rowDestination(block({ state: "next" }), {}, "C:\\Bib\\Dark", "D:\\Out")).toEqual({ dir: "C:\\Bib\\Dark", exact: false });
    expect(rowDestination(block({ state: "run" }), {}, null, "D:\\Out")).toEqual({ dir: "D:\\Out", exact: false });
    expect(rowDestination(block({ state: "skipped" }), {}, null, "D:\\Out")).toBeNull();
  });
});
