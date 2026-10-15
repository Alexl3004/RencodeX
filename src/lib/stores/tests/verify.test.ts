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

describe("groupVerifyChecks", () => {
  it("regroupe par thème dans un ordre fixe et omet les thèmes vides", () => {
    const g = groupVerifyChecks(mixed);
    expect(g.map((x) => x.id)).toEqual(["file", "video", "tracks", "metadata"]);
    expect(g[0].worst).toBe("failed");
    expect(g[1].worst).toBe("warning");
    expect(g[2].worst).toBe("ok");
  });

  it("chaque critère connu a un thème", () => {
    for (const id of Object.keys(VERIFY_CHECK_GROUP)) expect(VERIFY_CHECK_GROUP[id as VerifyCheckId]).toBeTruthy();
  });
});

describe("countChecks / worstStatus / verifyHeadline", () => {
  it("compte les critères par statut", () => {
    expect(countChecks(mixed)).toEqual({ ok: 3, warning: 1, failed: 1 });
  });
  it("pire statut", () => {
    expect(worstStatus([])).toBe("ok");
    expect(worstStatus(["ok", "warning"])).toBe("warning");
    expect(worstStatus(["warning", "failed", "ok"])).toBe("failed");
  });
  it("phrase de synthèse", () => {
    expect(verifyHeadline(mixed)).toBe("1 échec, 1 avertissement");
    expect(verifyHeadline({ status: "ok", checks: [mixed.checks[0]] })).toBe("Tous les contrôles sont OK");
  });
});

describe("filesWithReport", () => {
  const f = (s?: VerifyReport["status"]) => ({ result: s ? { verify: rep(s) } : undefined });
  it("filtre par statut et ignore les fichiers sans rapport", () => {
    const files = [f("ok"), f("warning"), f("failed"), f(), f("failed")];
    expect(filesWithReport(files)).toHaveLength(4);
    expect(filesWithReport(files, "failed")).toHaveLength(2);
    expect(filesWithReport(files, "warning")).toHaveLength(1);
  });
});

describe("formatVerifyReport", () => {
  it("détaille attendu / constaté seulement pour les anomalies", () => {
    const txt = formatVerifyReport("film.mkv", mixed);
    expect(txt).toContain("film.mkv");
    expect(txt).toContain("[Fichier]");
    expect(txt).toContain("attendu : 100 s   constaté : 40 s");
    expect(txt).not.toContain("Lecture ok\n    attendu");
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
  it("withCheckOverride écrit ou retire sans muter l'original", () => {
    const base = { duration: "off" as const };
    const a = withCheckOverride(base, ["hdr", "video_bitrate"], "failed");
    expect(a).toEqual({ duration: "off", hdr: "failed", video_bitrate: "failed" });
    expect(base).toEqual({ duration: "off" });
    expect(withCheckOverride(a, ["duration", "hdr"], null)).toEqual({ video_bitrate: "failed" });
  });
});
