import { describe, it, expect } from "vitest";
import { parseTolerance, summarizeVerify } from "../encoding/verify";
import type { VerifyReport } from "../types";

const rep = (status: VerifyReport["status"]): VerifyReport => ({
  status,
  checks: [
    { id: "duration", status, expected: "7200.5 s ± 5.0 s", actual: "3000.0 s", message: "Écart de 4200.5 s" },
    { id: "audio_tracks", status: "ok", expected: "2", actual: "2", message: "Audio : 2 piste(s), comme prévu" },
  ],
});

describe("summarizeVerify", () => {
  it("summarizeVerify", () => {
    // compte par statut et ignore les fichiers sans rapport
    {
      const c = summarizeVerify([
        { verify: rep("ok") }, { verify: rep("ok") }, { verify: rep("warning") },
        { verify: rep("failed") }, {}, { verify: null },
      ]);
      expect(c).toEqual({ ok: 2, warning: 1, failed: 1, total: 4 });
    }
    // vérification désactivée (aucun rapport) → total 0
    {
      expect(summarizeVerify([{}, {}]).total).toBe(0);
      expect(summarizeVerify([]).total).toBe(0);
    }
  });
});


describe("parseTolerance", () => {
  it("parseTolerance", () => {
    // accepte entiers, décimaux et virgule française
    {
      expect(parseTolerance("2")).toBe(2);
      expect(parseTolerance("0,5")).toBe(0.5);
      expect(parseTolerance(" 1.5 ")).toBe(1.5);
      expect(parseTolerance("0")).toBe(0);
    }
    // rejette vide, négatif et non numérique
    {
      expect(parseTolerance("")).toBeNull();
      expect(parseTolerance("  ")).toBeNull();
      expect(parseTolerance("-1")).toBeNull();
      expect(parseTolerance("abc")).toBeNull();
    }
  });
});


import { countChecks, verifyHeadline, worstStatus, sanitizeCheckOverrides } from "../encoding/verify";

const mixed: VerifyReport = {
  status: "failed",
  checks: [
    { id: "probe", status: "ok", expected: "", actual: "", message: "Lecture ok" },
    { id: "duration", status: "failed", expected: "100 s", actual: "40 s", message: "Écart de 60 s" },
    { id: "video_bitrate", status: "warning", expected: "5 Mb/s", actual: "1 Mb/s", message: "Débit bas" },
    { id: "audio_levels", status: "ok", expected: "", actual: "", message: "Volume correct" },
    { id: "title", status: "ok", expected: "", actual: "", message: "Titre conforme" },
  ],
};


describe("countChecks / worstStatus / verifyHeadline", () => {
  it("pire statut", () => {
    expect(worstStatus([])).toBe("ok");
    expect(worstStatus(["ok", "warning"])).toBe("warning");
    expect(worstStatus(["warning", "failed", "ok"])).toBe("failed");
  });
});


describe("réglage par critère", () => {
  it("sanitizeCheckOverrides écarte ids inconnus et valeurs invalides", () => {
    expect(sanitizeCheckOverrides({ duration: "off", hdr: "warning", av_sync: "failed", nope: "off", title: "banana", chapters: 3 }))
      .toEqual({ duration: "off", hdr: "warning", av_sync: "failed" });
    expect(sanitizeCheckOverrides(null)).toEqual({});
    expect(sanitizeCheckOverrides(["off"])).toEqual({});
    expect(sanitizeCheckOverrides("x")).toEqual({});
  });
});


import { formatVerifyReports, sortBySeverity } from "../encoding/verify";

describe("vue multi : tri et copie groupée", () => {
  const f = (filename: string, status?: VerifyReport["status"]) => ({
    filename,
    result: status ? { verify: { status, checks: [{ id: "probe" as const, status, expected: "", actual: "", message: "m" }] } } : {},
  });

  it("vue multi : tri et copie groupée", () => {
    // sortBySeverity : échec, avertissement, OK ; ordre conservé à gravité égale
    {
      const sorted = sortBySeverity([f("a", "ok"), f("b", "warning"), f("c", "failed"), f("d", "ok"), f("e", "failed")]);
      expect(sorted.map((x) => x.filename)).toEqual(["c", "e", "b", "a", "d"]);
    }
    // sortBySeverity ne modifie pas le tableau d'origine
    {
      const src = [f("a", "ok"), f("b", "failed")];
      sortBySeverity(src);
      expect(src.map((x) => x.filename)).toEqual(["a", "b"]);
    }
    // formatVerifyReports : un bloc par fichier avec rapport, les autres sont ignorés
    {
      const txt = formatVerifyReports([f("a.mkv", "ok"), f("sans.mkv"), f("b.mkv", "failed")]);
      expect(txt).toContain("a.mkv");
      expect(txt).toContain("b.mkv");
      expect(txt).not.toContain("sans.mkv");
      expect(txt.split("\n\n").length).toBeGreaterThanOrEqual(2);
    }
    // formatVerifyReports : aucun rapport → chaîne vide
    {
      expect(formatVerifyReports([f("a.mkv")])).toBe("");
    }
  });
});
