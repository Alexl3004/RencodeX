import { describe, it, expect } from "vitest";
import { VERIFY_CHECK_LABEL, parseTolerance, sanitizeTolerance, summarizeVerify, verifyTooltip } from "../encoding/verify";
import type { VerifyCheckId, VerifyReport } from "../types";

const rep = (status: VerifyReport["status"]): VerifyReport => ({
  status,
  checks: [
    { id: "duration", status, expected: "7200.5 s ± 5.0 s", actual: "3000.0 s", message: "Écart de 4200.5 s" },
    { id: "audio_tracks", status: "ok", expected: "2", actual: "2", message: "Audio : 2 piste(s), comme prévu" },
  ],
});

describe("summarizeVerify", () => {
  it("compte par statut et ignore les fichiers sans rapport", () => {
    const c = summarizeVerify([
      { verify: rep("ok") }, { verify: rep("ok") }, { verify: rep("warning") },
      { verify: rep("failed") }, {}, { verify: null },
    ]);
    expect(c).toEqual({ ok: 2, warning: 1, failed: 1, total: 4 });
  });

  it("vérification désactivée (aucun rapport) → total 0", () => {
    expect(summarizeVerify([{}, {}]).total).toBe(0);
    expect(summarizeVerify([]).total).toBe(0);
  });
});


describe("parseTolerance", () => {
  it("accepte entiers, décimaux et virgule française", () => {
    expect(parseTolerance("2")).toBe(2);
    expect(parseTolerance("0,5")).toBe(0.5);
    expect(parseTolerance(" 1.5 ")).toBe(1.5);
    expect(parseTolerance("0")).toBe(0);
  });
  it("rejette vide, négatif et non numérique", () => {
    expect(parseTolerance("")).toBeNull();
    expect(parseTolerance("  ")).toBeNull();
    expect(parseTolerance("-1")).toBeNull();
    expect(parseTolerance("abc")).toBeNull();
  });
});


import {
  countChecks, filesWithReport, formatVerifyReport, groupVerifyChecks, verifyHeadline, worstStatus,
  VERIFY_CHECK_GROUP, sanitizeCheckOverrides, withCheckOverride,
} from "../encoding/verify";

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
