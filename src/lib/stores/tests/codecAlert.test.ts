import { describe, it, expect } from "vitest";
import {
  BPP_PRESETS, BPP_RANGE, DEFAULT_CODEC_ALERT_PREFS, isCodecAlertOff, sanitizeCodecAlertPrefs,
  type CodecAlertPrefs,
} from "../appearance/codecAlertPrefsModel";
import { computeCopyAlert, computeCopyHint, GOOD_BPP_THRESHOLD, NO_COPY_HINT } from "../files/copyHint";
import { getCopyWarning } from "../../fileTable/statusView";
import { DEFAULT_APPEARANCE, sanitizeAppearance } from "../appearance/appearanceModel";
import type { AppFile, StreamInfo } from "../types";

const prefs = (o: Partial<CodecAlertPrefs> = {}): CodecAlertPrefs => ({ ...DEFAULT_CODEC_ALERT_PREFS, ...o });

/**
 * Fichier 1920×1080 à 24 i/s, débit vidéo imposé (bit/s). bpp = débit / (1920·1080·24) :
 * 4 Mb/s ≈ 0.080 (faible), 8 Mb/s ≈ 0.161 (élevé).
 */
const file = (codec: string, videoBitrate: number, o: Partial<AppFile> = {}): AppFile => ({
  path: "a.mkv", filename: "a.mkv", size_mb: 1000, duration_secs: 3600, fps: 24,
  audio_langs: [], sub_langs: [], output_name: "a", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
  status: "ready",
  streams: [{ index: 0, codec_type: "video", codec_name: codec, language: "", width: 1920, height: 1080 } as StreamInfo],
  stream_extras: [{ index: 0, bit_rate: videoBitrate }],
  ...o,
});

const LOW = 4_000_000;   // ≈ 0.080 bpp
const HIGH = 8_000_000;  // ≈ 0.161 bpp

describe("sanitizeCodecAlertPrefs", () => {
  it("sanitizeCodecAlertPrefs", () => {
    // rend les valeurs par défaut pour n'importe quoi
    {
      expect(sanitizeCodecAlertPrefs(null)).toEqual(DEFAULT_CODEC_ALERT_PREFS);
      expect(sanitizeCodecAlertPrefs("x")).toEqual(DEFAULT_CODEC_ALERT_PREFS);
      expect(sanitizeCodecAlertPrefs({})).toEqual(DEFAULT_CODEC_ALERT_PREFS);
    }
    // rejette les valeurs invalides champ par champ et garde les valides
    {
      const p = sanitizeCodecAlertPrefs({ hevc: false, av1: "oui", scope: "nope", row: "badge", infoBanner: 0, bppThreshold: "x" });
      expect(p).toEqual({ ...DEFAULT_CODEC_ALERT_PREFS, hevc: false, row: "badge" });
    }
    // borne le seuil et arrondit à 3 décimales
    {
      expect(sanitizeCodecAlertPrefs({ bppThreshold: -1 }).bppThreshold).toBe(BPP_RANGE.min);
      expect(sanitizeCodecAlertPrefs({ bppThreshold: 99 }).bppThreshold).toBe(BPP_RANGE.max);
      expect(sanitizeCodecAlertPrefs({ bppThreshold: 0.123456 }).bppThreshold).toBe(0.123);
      expect(sanitizeCodecAlertPrefs({ bppThreshold: NaN }).bppThreshold).toBe(DEFAULT_CODEC_ALERT_PREFS.bppThreshold);
    }
    // le seuil par défaut est celui d'avant les réglages, et « Standard » le propose
    {
      expect(DEFAULT_CODEC_ALERT_PREFS.bppThreshold).toBe(GOOD_BPP_THRESHOLD);
      expect(BPP_PRESETS.find((p) => p.id === "standard")!.bpp).toBe(GOOD_BPP_THRESHOLD);
    }
  });
});

describe("isCodecAlertOff", () => {
  it("vrai si aucun codec, ou ni tableau ni bandeau", () => {
    expect(isCodecAlertOff(prefs())).toBe(false);
    expect(isCodecAlertOff(prefs({ hevc: false, av1: false }))).toBe(true);
    expect(isCodecAlertOff(prefs({ row: "off", infoBanner: false }))).toBe(true);
    expect(isCodecAlertOff(prefs({ row: "off" }))).toBe(false);
    expect(isCodecAlertOff(prefs({ hevc: false }))).toBe(false);
  });
});

describe("computeCopyHint — seuil réglable", () => {
  it("computeCopyHint — seuil réglable", () => {
    // garde le seuil historique par défaut
    {
      expect(computeCopyHint(file("hevc", LOW)).suggest).toBe(true);
      expect(computeCopyHint(file("hevc", HIGH)).suggest).toBe(false);
    }
    // un seuil plus large conseille la copie sur un débit plus élevé
    {
      expect(computeCopyHint(file("hevc", HIGH), 0.2).suggest).toBe(true);
    }
    // un seuil plus strict ne la conseille plus sur un débit modéré
    {
      expect(computeCopyHint(file("hevc", LOW), 0.05).suggest).toBe(false);
    }
  });
});

describe("computeCopyAlert", () => {
  it("computeCopyAlert", () => {
    // avec les réglages par défaut, se comporte comme avant
    {
      const d = DEFAULT_CODEC_ALERT_PREFS;
      expect(computeCopyAlert(file("hevc", LOW), d)).toEqual(computeCopyHint(file("hevc", LOW)));
      expect(computeCopyAlert(file("av1", HIGH), d)).toEqual(computeCopyHint(file("av1", HIGH)));
      expect(computeCopyAlert(file("h264", LOW), d)).toEqual(NO_COPY_HINT);
    }
    // coupe un codec à la fois
    {
      expect(computeCopyAlert(file("hevc", LOW), prefs({ hevc: false }))).toEqual(NO_COPY_HINT);
      expect(computeCopyAlert(file("hevc", LOW), prefs({ av1: false })).codec).toBe("HEVC");
      expect(computeCopyAlert(file("av1", LOW), prefs({ av1: false }))).toEqual(NO_COPY_HINT);
      expect(computeCopyAlert(file("av1", LOW), prefs({ hevc: false })).codec).toBe("AV1");
      // h265 est un alias de HEVC
      expect(computeCopyAlert(file("h265", LOW), prefs({ hevc: false }))).toEqual(NO_COPY_HINT);
    }
    // portée « faible débit » : ignore les sources à débit élevé
    {
      const p = prefs({ scope: "lowBitrate" });
      expect(computeCopyAlert(file("hevc", HIGH), p)).toEqual(NO_COPY_HINT);
      expect(computeCopyAlert(file("hevc", LOW), p).suggest).toBe(true);
    }
    // portée « faible débit » suit le seuil
    {
      expect(computeCopyAlert(file("hevc", HIGH), prefs({ scope: "lowBitrate", bppThreshold: 0.2 })).suggest).toBe(true);
    }
    // sans débit calculable, la portée « faible débit » n'alerte pas
    {
      const f = file("hevc", LOW, { size_mb: 0, duration_secs: 0, stream_extras: [] });
      expect(computeCopyAlert(f, prefs()).codec).toBe("HEVC");
      expect(computeCopyAlert(f, prefs({ scope: "lowBitrate" }))).toEqual(NO_COPY_HINT);
    }
  });
});

describe("getCopyWarning (ligne du tableau)", () => {
  it("getCopyWarning (ligne du tableau)", () => {
    // par défaut : teinte + badge, comme avant
    {
      const w = getCopyWarning(file("hevc", LOW), "encode");
      expect(w).toMatchObject({ label: "Mode copie", tint: true });
      expect(getCopyWarning(file("av1", HIGH), "encode")).toMatchObject({ label: "AV1 hors copie", tint: true });
    }
    // « badge seul » garde le badge sans teinter la ligne
    {
      expect(getCopyWarning(file("hevc", LOW), "encode", prefs({ row: "badge" }))).toMatchObject({ label: "Mode copie", tint: false });
    }
    // « aucune » supprime l'alerte
    {
      expect(getCopyWarning(file("hevc", LOW), "encode", prefs({ row: "off" }))).toBeNull();
    }
    // respecte codecs et portée
    {
      expect(getCopyWarning(file("av1", LOW), "encode", prefs({ av1: false }))).toBeNull();
      expect(getCopyWarning(file("hevc", HIGH), "encode", prefs({ scope: "lowBitrate" }))).toBeNull();
    }
    // garde les règles existantes : rien en mode copie, ni hors fichiers prêts / en file
    {
      expect(getCopyWarning(file("hevc", LOW), "copy")).toBeNull();
      expect(getCopyWarning(file("hevc", LOW, { status: "done" }), "encode")).toBeNull();
      expect(getCopyWarning(file("hevc", LOW, { status: "queued" }), "encode")).not.toBeNull();
    }
  });
});

describe("AppearanceSettings.codecAlert", () => {
  it("AppearanceSettings.codecAlert", () => {
    // a une valeur par défaut, y compris pour une ancienne config sans ce champ
    {
      expect(DEFAULT_APPEARANCE.codecAlert).toEqual(DEFAULT_CODEC_ALERT_PREFS);
      expect(sanitizeAppearance(null).codecAlert).toEqual(DEFAULT_CODEC_ALERT_PREFS);
      expect(sanitizeAppearance({ uiScale: 110 }).codecAlert).toEqual(DEFAULT_CODEC_ALERT_PREFS);
    }
    // est assaini à la lecture (stockage corrompu ou importé)
    {
      const a = sanitizeAppearance({ codecAlert: { hevc: false, row: "bogus", bppThreshold: 7 } });
      expect(a.codecAlert).toEqual({ ...DEFAULT_CODEC_ALERT_PREFS, hevc: false, bppThreshold: BPP_RANGE.max });
    }
    // ne partage pas d'objet avec les valeurs par défaut
    {
      const a = sanitizeAppearance(null);
      a.codecAlert.hevc = false;
      expect(DEFAULT_CODEC_ALERT_PREFS.hevc).toBe(true);
      expect(sanitizeAppearance(null).codecAlert.hevc).toBe(true);
    }
  });
});

describe("source HEVC/AV1 réencodée en H.264", () => {
  it("source HEVC/AV1 réencodée en H.264", () => {
    // suggère la copie même à fort débit (cas le plus défavorable)
    {
      const hint = computeCopyHint(file("hevc", HIGH), GOOD_BPP_THRESHOLD, "h264");
      expect(hint.suggest).toBe(true);
      expect(hint.reason).toContain("H.264");
    }
    // reste muet à fort débit en HEVC cible
    {
      expect(computeCopyHint(file("hevc", HIGH)).suggest).toBe(false);
    }
  });
});
