import { describe, expect, it } from "vitest";
import { NO_OUTCOME, outcomeLine, outcomeTitle, presetOutcome, presetSettingsKey, qualityText } from "../presetOutcome";
import type { EncodedFileRow } from "#lib/stores/files/encodedFiles";

const row = (o: Partial<EncodedFileRow> = {}): EncodedFileRow => ({
  name: "a.mkv", original_mb: 1000, encoded_mb: 500, ratio_pct: 50, duration_s: 1440, encode_secs: 240,
  encoded_at: "2026-11-01T10:00:00Z", crf: 28, preset: "p5", video_mode: "encode", video_codec: "hevc",
  quality_metric: null, quality_score: null, ...o,
});
const balanced = { videoMode: "encode" as const, videoCodec: "hevc" as const, crf: 28, preset: "p5" };

describe("presetSettingsKey", () => {
  it("même format que la clé de l'historique", () => {
    expect(presetSettingsKey(balanced)).toBe("encode|hevc|28|p5");
    expect(presetSettingsKey({ ...balanced, preset: "P7", videoCodec: "h264" })).toBe("encode|h264|28|p7");
    expect(presetSettingsKey({ ...balanced, videoMode: "copy" })).toBe("copy");
  });
});

describe("presetOutcome", () => {
  it("null sans fichier correspondant", () => {
    expect(presetOutcome(balanced, [row({ crf: 24 })])).toBeNull();
    expect(presetOutcome(balanced, [])).toBeNull();
  });
  it("taille moyenne pondérée par la source, vitesse médiane, sur les réglages identiques", () => {
    const o = presetOutcome(balanced, [
      row({ original_mb: 1000, encoded_mb: 400, encode_secs: 240 }),   // 0,4 · 6×
      row({ original_mb: 3000, encoded_mb: 1500, encode_secs: 480 }),  // 0,5 · 3×
      row({ original_mb: 1000, encoded_mb: 900, encode_secs: 120 }),   // 0,9 · 12×
      row({ crf: 24, encoded_mb: 100 }),            // autre CQ : ignoré
      row({ video_mode: "", encoded_mb: 100 }),     // ancienne ligne : ignorée
    ])!;
    expect(o.files).toBe(3);
    expect(Math.round(o.gainPct)).toBe(-44);      // (400 + 1500 + 900) / 5000 = 0,56
    expect(o.speed).toBe(6);
    expect(o.quality).toBeNull();
  });
  it("ratio borné comme côté Rust", () => {
    expect(Math.round(presetOutcome(balanced, [row({ encoded_mb: 10 })])!.gainPct)).toBe(-95);
  });
  it("preset NVENC comparé sans casse", () => {
    expect(presetOutcome(balanced, [row({ preset: "P5" })])?.files).toBe(1);
  });
  it("qualité moyenne de la métrique la plus fréquente", () => {
    const o = presetOutcome(balanced, [
      row({ quality_metric: "vmaf", quality_score: 94 }),
      row({ quality_metric: "vmaf", quality_score: 96 }),
      row({ quality_metric: "ssim", quality_score: 0.98 }),
    ])!;
    expect(o.quality).toEqual({ metric: "vmaf", score: 95, files: 2 });
  });
});

describe("libellés", () => {
  it("ligne courte et infobulle", () => {
    const o = { files: 120, gainPct: -51.7, speed: 6.04, quality: { metric: "vmaf" as const, score: 95.2, files: 80 } };
    expect(outcomeLine(o)).toBe("≈ −52 % · 6× · VMAF 95 · 120 fichiers");
    expect(outcomeTitle(o)).toContain("80 fichiers mesurés");
    expect(outcomeLine({ files: 1, gainPct: 0, speed: null, quality: null })).toBe("≈ 0 % · 1 fichier");
    expect(qualityText({ metric: "ssim", score: 0.9812, files: 1 })).toBe("SSIM 0,981");
    expect(NO_OUTCOME).toMatch(/^Pas encore/);
  });
});

describe("fenêtre d'historique", () => {
  it("garde les 100 encodages les plus récents, comme l'estimation de la file", () => {
    const old = Array.from({ length: 50 }, (_, i) => row({ encoded_at: `2025-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`, encoded_mb: 900 }));
    const recent = Array.from({ length: 100 }, (_, i) => row({ encoded_at: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`, encoded_mb: 400 }));
    const o = presetOutcome(balanced, [...old, ...recent])!;
    expect(o.files).toBe(100);
    expect(Math.round(o.gainPct)).toBe(-60);
  });
});
