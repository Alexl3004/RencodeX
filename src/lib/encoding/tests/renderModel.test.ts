import { describe, expect, it } from "vitest";
import { bilan, bilanVerdict, dirOf, doneRatio, encodedSoFar, fileLabel, outputFolder, estimateOutputMb, rowControls, rowDestination, rowState, rowTime, runColumns, runTab, shortSecs, type RunColumn } from "../renderModel";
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
    expect(rowState(block({ state: "cancelled" }), wait("a", 1), false)).toEqual({ text: "Annulé", tone: "muted" }); // voulu : pas un échec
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

describe("fichier en cours", () => {
  it("sépare l'œuvre de l'épisode ; sans œuvre, le nom de sortie", () => {
    expect(fileLabel({ output_name: "x", remote_kind: { title: "Œuvre" }, cleaned: { title: "oeuvre", season_episode: "S01E02" } })).toEqual({ work: "Œuvre", episode: "S01E02" });
    expect(fileLabel({ output_name: "Film (2026)", cleaned: { title: " ", season_episode: "S01E02" } })).toEqual({ work: "Film (2026)", episode: "" });
  });

  it("taille encodée : prolonge ce qui est écrit, sinon le taux des terminés", () => {
    const MB = 1_048_576;
    expect(encodedSoFar({ percent: 50, encoded_bytes: 200 * MB }, 1000, 0.9)).toEqual({ doneMb: 200, totalMb: 400 });
    expect(encodedSoFar({ percent: 2, encoded_bytes: 5 * MB }, 1000, 0.5)).toEqual({ doneMb: 5, totalMb: 500 });
    expect(encodedSoFar({ percent: 2, encoded_bytes: 5 * MB }, 1000, null)).toEqual({ doneMb: 5, totalMb: null });
    expect(encodedSoFar({ percent: 1, encoded_bytes: 60 * MB }, 100, 0.5)).toEqual({ doneMb: 60, totalMb: 60 });
    expect(encodedSoFar(null, 1000, null)).toEqual({ doneMb: null, totalMb: null });
  });
});

describe("runColumns", () => {
  const ALL: RunColumn[] = ["name", "state", "dur", "size", "gain", "ctl", "dest"];
  const shown = (w: number, has = ALL) => [...runColumns(w, new Set(has)).shown];
  const minSum = (t: string) => [...t.matchAll(/minmax\((\d+)px/g)].reduce((s, m) => s + Number(m[1]), 0);

  it("garde toutes les colonnes tant que leurs minimums tiennent", () => {
    expect(shown(1400)).toEqual(ALL);
    expect(shown(712)).toEqual(ALL);
    expect(shown(0)).toEqual(ALL);
  });

  it("masque Destination, puis Contrôles et Durée", () => {
    expect(shown(711)).toEqual(ALL.filter((c) => c !== "dest"));
    expect(shown(600)).toEqual(["name", "state", "dur", "size", "gain"]);
    expect(shown(500)).toEqual(["name", "state", "size", "gain"]);
  });

  it("ne déborde jamais de la largeur minimale de la fenêtre", () => {
    for (let w = 436; w <= 1600; w += 1) expect(minSum(runColumns(w, new Set(ALL)).template)).toBeLessThanOrEqual(w);
  });

  it("partage la place libre entre le nom et Destination, sinon la donne au nom", () => {
    expect(runColumns(1400, new Set(ALL)).template).toMatch(/^minmax\(160px, 1fr\).* minmax\(100px, 1fr\)$/);
    expect(runColumns(546, new Set(ALL)).template).toMatch(/^minmax\(160px, 1fr\)/);
  });

  it("ignore les colonnes sans valeur avant d'en masquer", () => {
    expect(shown(480, ["name", "state", "size", "dest"])).toEqual(["name", "state", "size", "dest"]);
  });
});

describe("runTab", () => {
  const block = (state: string) => ({ state }) as unknown as Parameters<typeof runTab>[0];
  const file = (status?: string) => ({ result: status ? { verify: { status } } : null }) as unknown as Parameters<typeof runTab>[1];
  it("sépare les terminés de ceux à vérifier", () => {
    expect(runTab(block("done"), file("ok"))).toBe("done");
    expect(runTab(block("done"), file())).toBe("done");
    expect(runTab(block("done"), file("warning"))).toBe("check");
    expect(runTab(block("done"), file("failed"))).toBe("check");
  });
  it("garde l'état des autres, annulés avec les ignorés", () => {
    expect(["run", "next", "error", "skipped", "cancelled"].map((x) => runTab(block(x), file()))).toEqual(["run", "next", "error", "skipped", "skipped"]);
  });
});
