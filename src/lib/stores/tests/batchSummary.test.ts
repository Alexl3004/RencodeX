import { describe, it, expect } from "vitest";
import { buildBatchSummary, classifyResult, firstLine } from "../encoding/batchSummary";
import type { EncodeSummary, FileResult, VerifyReport } from "../types";

function res(over: Partial<FileResult> = {}): FileResult {
  return {
    job_id: over.path ?? "j", path: "C:/a.mkv", name: "a.mkv", status: "ok",
    original_mb: 1000, encoded_mb: 400, duration_secs: 60, encode_secs: 30,
    ...over,
  } as FileResult;
}
function report(status: "ok" | "warning" | "failed"): VerifyReport {
  return {
    status,
    checks: [
      { id: "duration", status, expected: "", actual: "", message: "" },
      { id: "audio_languages", status: "ok", expected: "", actual: "", message: "" },
    ],
  } as VerifyReport;
}
function sum(files: FileResult[], over: Partial<EncodeSummary> = {}): EncodeSummary {
  return { files, total_original_mb: 2000, total_encoded_mb: 800, total_secs: 125, ...over };
}

describe("classifyResult", () => {
  it("ok sans rapport (vérification désactivée) → ok", () => {
    expect(classifyResult(res())).toEqual({ kind: "ok", detail: "" });
  });
  it("ok + vérification OK → ok", () => {
    expect(classifyResult(res({ verify: report("ok") })).kind).toBe("ok");
  });
  it("ok + vérification en avertissement → warning, avec le critère fautif", () => {
    const c = classifyResult(res({ verify: report("warning") }));
    expect(c.kind).toBe("warning");
    expect(c.detail).not.toBe("");
    expect(c.detail).not.toContain("audio_languages");
  });
  it("ok + vérification échouée → error", () => {
    const c = classifyResult(res({ verify: report("failed") }));
    expect(c.kind).toBe("error");
    expect(c.detail).toMatch(/^Vérification échouée/);
  });
  it("error → message d'erreur (première ligne seulement)", () => {
    const c = classifyResult(res({ status: "error", error_msg: "\n  Boom\nstderr: ..." }));
    expect(c).toEqual({ kind: "error", detail: "Boom" });
  });
  it("error sans message → libellé par défaut", () => {
    expect(classifyResult(res({ status: "error" })).detail).toBe("Erreur d'encodage");
  });
  it("skipped / cancelled", () => {
    expect(classifyResult(res({ status: "skipped" })).kind).toBe("skipped");
    expect(classifyResult(res({ status: "cancelled" })).kind).toBe("cancelled");
  });
});

describe("buildBatchSummary", () => {
  const files = [
    res({ path: "C:/ok1.mkv", name: "ok1.mkv" }),
    res({ path: "C:/warn.mkv", name: "warn.mkv", verify: report("warning") }),
    res({ path: "C:/err.mkv", name: "err.mkv", status: "error", error_msg: "x", original_mb: 0, encoded_mb: 0 }),
    res({ path: "C:/ok2.mkv", name: "ok2.mkv", original_mb: 1000, encoded_mb: 1200 }),
    res({ path: "C:/skip.mkv", name: "skip.mkv", status: "skipped" }),
  ];
  const v = buildBatchSummary(sum(files));

  it("compte chaque catégorie", () => {
    expect(v.total).toBe(5);
    expect(v.okCount).toBe(2);
    expect(v.warningCount).toBe(1);
    expect(v.errorCount).toBe(1);
    expect(v.skippedCount).toBe(1);
    expect(v.cancelledCount).toBe(0);
  });
  it("reprend les totaux du backend : Mo économisés, % et durée", () => {
    expect(v.savedMb).toBe(1200);
    expect(v.gainPct).toBeCloseTo(60);
    expect(v.totalSecs).toBe(125);
  });
  it("trie par gravité en gardant l'ordre de la file à égalité", () => {
    expect(v.rows.map((r) => r.name)).toEqual(["err.mkv", "warn.mkv", "skip.mkv", "ok1.mkv", "ok2.mkv"]);
  });
  it("gain par fichier : négatif si la sortie est plus lourde, 0 si non encodé", () => {
    const by = Object.fromEntries(v.rows.map((r) => [r.name, r.savedMb]));
    expect(by["ok1.mkv"]).toBe(600);
    expect(by["ok2.mkv"]).toBe(-200);
    expect(by["err.mkv"]).toBe(0);
    expect(by["skip.mkv"]).toBe(0);
  });
  it("hasReport suit la présence d'un rapport", () => {
    expect(v.rows.find((r) => r.name === "warn.mkv")!.hasReport).toBe(true);
    expect(v.rows.find((r) => r.name === "ok1.mkv")!.hasReport).toBe(false);
  });
  it("nameOf remplace le nom affiché", () => {
    const w = buildBatchSummary(sum([res()]), () => "Nom.final.mkv");
    expect(w.rows[0].name).toBe("Nom.final.mkv");
  });
  it("taille d'origine nulle → gainPct null, jamais NaN", () => {
    const w = buildBatchSummary(sum([res({ status: "error" })], { total_original_mb: 0, total_encoded_mb: 0 }));
    expect(w.gainPct).toBeNull();
    expect(w.savedMb).toBe(0);
  });
  it("lot vide", () => {
    const w = buildBatchSummary(sum([], { total_original_mb: 0, total_encoded_mb: 0, total_secs: 0 }));
    expect(w.total).toBe(0);
    expect(w.rows).toEqual([]);
  });
});

describe("firstLine", () => {
  it("ignore les lignes vides et les espaces", () => {
    expect(firstLine("\n\n  a  \nb")).toBe("a");
    expect(firstLine(undefined)).toBe("");
    expect(firstLine("")).toBe("");
  });
});
