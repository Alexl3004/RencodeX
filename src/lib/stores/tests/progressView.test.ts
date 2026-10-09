import { describe, it, expect } from "vitest";
import {
  aggregateFiles,
  audioSummary,
  computeExtractPercent,
  computeTotalPercent,
  estimateBatchGain,
  isSelectionActive,
  isSpeedKnown,
  presetLabel,
  selectActiveFiles,
  summarize,
  videoSummary,
} from "../encoding/progressView";
import type { AppFile, EncodeSummary, FileResult, ProgressEvent } from "../types";

function file(over: Partial<AppFile> = {}): AppFile {
  return {
    path: "C:/a.mkv", filename: "a.mkv", size_mb: 1000, duration_secs: 600, fps: 24,
    audio_langs: [], sub_langs: [], streams: [], status: "ready",
    output_name: "a", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
    ...over,
  } as AppFile;
}
function prog(over: Partial<ProgressEvent> = {}): ProgressEvent {
  return { file_index: 0, file_total: 4, file_name: "a.mkv", percent: 50, speed: 10, remaining_file: 5, remaining_total: 20, ...over };
}
function res(status: FileResult["status"]): FileResult {
  return { job_id: status, path: `C:/${status}.mkv`, name: `${status}.mkv`, status } as FileResult;
}
const noSel = { encodeMode: false, encodeSelected: new Set<string>(), extractMode: false, extractSelected: new Set<string>() };

describe("sélection", () => {
  const files = [file({ path: "1" }), file({ path: "2" }), file({ path: "3" })];
  it("tous les fichiers sans sélection", () => {
    expect(selectActiveFiles(files, noSel)).toHaveLength(3);
    expect(isSelectionActive(noSel)).toBe(false);
  });
  it("la sélection d'encodage prime", () => {
    const sel = { ...noSel, encodeMode: true, encodeSelected: new Set(["2"]), extractMode: true, extractSelected: new Set(["1", "3"]) };
    expect(selectActiveFiles(files, sel).map((f) => f.path)).toEqual(["2"]);
    expect(isSelectionActive(sel)).toBe(true);
  });
  it("mode actif mais sélection vide = tous", () => {
    expect(selectActiveFiles(files, { ...noSel, encodeMode: true })).toHaveLength(3);
  });
  it("sélection d'extraction seule", () => {
    const sel = { ...noSel, extractMode: true, extractSelected: new Set(["3"]) };
    expect(selectActiveFiles(files, sel).map((f) => f.path)).toEqual(["3"]);
  });
});

describe("progression", () => {
  it("totalPercent", () => {
    expect(computeTotalPercent(null)).toBe(0);
    expect(computeTotalPercent(prog())).toBeCloseTo(12.5);
    expect(computeTotalPercent(prog({ file_total: 1, percent: 40 }))).toBeCloseTo(40);
    expect(computeTotalPercent(prog({ file_total: 0 }))).toBe(0);
    expect(computeTotalPercent(prog({ file_index: 3, percent: 100 }))).toBe(100);
  });
  it("seuil de vitesse", () => {
    expect(isSpeedKnown(null)).toBe(false);
    expect(isSpeedKnown(prog({ speed: 0 }))).toBe(false);
    expect(isSpeedKnown(prog({ speed: 0.05 }))).toBe(false);
    expect(isSpeedKnown(prog({ speed: 0.06 }))).toBe(true);
  });
  it("extractPercent", () => {
    expect(computeExtractPercent(null)).toBe(0);
    expect(computeExtractPercent({ file_index: 1, file_total: 4, file_name: "x", percent: 0 })).toBe(25);
  });
});

describe("gain estimé", () => {
  it("null sans fichier terminé", () => {
    expect(estimateBatchGain([file(), file()])).toBeNull();
  });
  it("projette le ratio moyen sur le reste", () => {
    const done = file({ status: "done", size_mb: 1000, result: { original_mb: 1000, encoded_mb: 500 } as FileResult });
    const todo = file({ status: "queued", size_mb: 1000 });
    const e = estimateBatchGain([done, todo])!;
    expect(e.avgRatio).toBeCloseTo(0.5);
    expect(e.estimatedTotalMb).toBeCloseTo(1000);
    expect(e.gainPct).toBeCloseTo(50);
  });
  it("ignore les fichiers en erreur dans le reste", () => {
    const done = file({ status: "done", size_mb: 1000, result: { original_mb: 1000, encoded_mb: 500 } as FileResult });
    const err = file({ status: "error", size_mb: 1000 });
    expect(estimateBatchGain([done, err])!.estimatedTotalMb).toBeCloseTo(500);
  });
});

describe("résumé de fin", () => {
  const mk = (...st: FileResult["status"][]): EncodeSummary =>
    ({ files: st.map(res), total_original_mb: 0, total_encoded_mb: 0, total_secs: 0 });
  it("tout ok", () => {
    const v = summarize(mk("ok", "ok"));
    expect(v.allOk).toBe(true); expect(v.wasCancelled).toBe(false); expect(v.failed).toHaveLength(0);
  });
  it("annulé = au moins une annulation et zéro succès", () => {
    expect(summarize(mk("cancelled", "cancelled")).wasCancelled).toBe(true);
    expect(summarize(mk("ok", "cancelled")).wasCancelled).toBe(false);
  });
  it("seuls les 'error' sont des échecs", () => {
    const v = summarize(mk("ok", "error", "cancelled", "skipped"));
    expect(v.failed).toHaveLength(1);
    expect(v.cancelledCount).toBe(1);
    expect(v.skippedCount).toBe(1);
    expect(v.allOk).toBe(false);
  });
});

describe("agrégats", () => {
  it("compte", () => {
    const a = aggregateFiles([
      file({ size_mb: 100, sub_langs: ["fr", "en"] }),
      file({ size_mb: 50, status: "error" }),
    ]);
    expect(a).toEqual({ count: 2, totalMb: 150, readyCount: 1, errorCount: 1, subCount: 2 });
  });
});

describe("résumé des réglages", () => {
  it("préréglages", () => {
    expect(presetLabel(null, [])).toBeNull();
    expect(presetLabel("fast", [])).toBe("Rapide");
    expect(presetLabel("x1", [{ id: "x1", label: "Mon preset" }])).toBe("Mon preset");
    expect(presetLabel("inconnu", [])).toBeNull();
  });
  it("vidéo", () => {
    expect(videoSummary("copy", 22, "p5")).toBe("Copie");
    expect(videoSummary("encode", 22, "p6")).toBe("H.265 · CRF 22 · P6");
    expect(videoSummary("encode", 22, null)).toBe("H.265 · CRF 22 · P5");
  });
  it("audio", () => {
    expect(audioSummary({}, 192)).toBe("Copie");
    expect(audioSummary({ a: { action: "copy", targetCodec: "aac" } }, 192)).toBe("Copie");
    expect(audioSummary({ __default__: { action: "copy", targetCodec: "aac" }, b: { action: "reencode", targetCodec: "opus" } }, 192)).toBe("Copie");
    expect(audioSummary({ a: { action: "reencode", targetCodec: "aac" }, b: { action: "reencode", targetCodec: "opus" } }, 160)).toBe("AAC/OPUS · 160k");
  });
});
