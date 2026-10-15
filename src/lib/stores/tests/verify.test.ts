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

describe("verifyTooltip", () => {
  it("donne le statut puis une ligne par critère", () => {
    const lines = verifyTooltip(rep("failed")).split("\n");
    expect(lines[0]).toBe("Vérification : Échec");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("Durée");
    expect(lines[2]).toContain("✓");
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

describe("sanitizeTolerance", () => {
  it("garde une valeur valide, sinon le défaut", () => {
    expect(sanitizeTolerance(5, 2)).toBe(5);
    expect(sanitizeTolerance(0, 2)).toBe(0);
    expect(sanitizeTolerance(undefined, 2)).toBe(2);
    expect(sanitizeTolerance(-1, 2)).toBe(2);
    expect(sanitizeTolerance(NaN, 1)).toBe(1);
    expect(sanitizeTolerance("3", 1)).toBe(1);
  });
});

describe("VERIFY_CHECK_LABEL", () => {
  // Miroir de `VerifyCheck.id` côté Rust : un critère sans libellé afficherait son identifiant brut.
  const IDS: VerifyCheckId[] = [
    "probe", "duration", "video_tracks", "audio_tracks", "subtitle_tracks",
    "video_codec", "video_pixfmt", "video_resolution", "video_fps", "hdr", "dolby_vision", "video_bitrate",
    "audio_languages", "sub_languages", "audio_default", "sub_default", "track_titles", "title", "chapters",
    "av_sync", "audio_levels", "quality",
  ];

  it("a un libellé distinct et non vide pour chaque critère", () => {
    const labels = IDS.map((id) => VERIFY_CHECK_LABEL[id]);
    expect(labels.every((l) => typeof l === "string" && l.length > 0)).toBe(true);
    expect(new Set(labels).size).toBe(IDS.length);
    expect(Object.keys(VERIFY_CHECK_LABEL).sort()).toEqual([...IDS].sort());
  });

  it("l'infobulle affiche le libellé d'un nouveau critère", () => {
    const r: VerifyReport = {
      status: "failed",
      checks: [{ id: "video_codec", status: "failed", expected: "hevc · Main 10", actual: "h264 · High", message: "Codec h264 au lieu de HEVC" }],
    };
    expect(verifyTooltip(r).split("\n")[1]).toBe("✕ Codec vidéo — Codec h264 au lieu de HEVC");
  });
});
