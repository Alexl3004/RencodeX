import { describe, expect, it } from "vitest";
import { intentSettings, intentSummary } from "../presetIntent";

describe("presetIntent", () => {
  it("part du préréglage intégré le plus proche", () => {
    // Partage + équilibre = Équilibré (CQ 28, P5, sans AQ) ; Archive = Archive (CQ 20, P7, multipass complet).
    expect(intentSettings({ usage: "share", priority: "balanced", audio: "keep" })).toMatchObject({
      crf: 28, preset: "p5", spatialAq: false, multipass: "disabled", audioPresetId: "audio_smart",
    });
    expect(intentSettings({ usage: "archive", priority: "balanced", audio: "keep" })).toMatchObject({
      crf: 20, preset: "p7", spatialAq: true, multipass: "fullres", audioPresetId: "audio_copy_all",
    });
    expect(intentSettings({ usage: "tv", priority: "balanced", audio: "keep" }).crf).toBe(24);
  });

  it("décale la qualité selon la priorité, sans sortir de l'échelle", () => {
    expect(intentSettings({ usage: "share", priority: "size", audio: "keep" }).crf).toBe(31);
    expect(intentSettings({ usage: "share", priority: "quality", audio: "keep" }).crf).toBe(26);
    // Archive + qualité : 20 − 2 = 18, borne basse de l'échelle HEVC.
    expect(intentSettings({ usage: "archive", priority: "quality", audio: "keep" }).crf).toBe(18);
  });

  it("allège l'audio en AAC, plus léger pour le partage", () => {
    expect(intentSettings({ usage: "share", priority: "balanced", audio: "light" })).toMatchObject({
      audioPresetId: "audio_reencode_all", audioBitrate: 128,
    });
    expect(intentSettings({ usage: "tv", priority: "balanced", audio: "light" }).audioBitrate).toBe(192);
  });

  it("résume ce qui est appliqué", () => {
    expect(intentSummary({ usage: "share", priority: "balanced", audio: "keep" })).toBe("CQ 28 · P5 · audio intelligent");
    expect(intentSummary({ usage: "archive", priority: "balanced", audio: "keep" })).toBe("CQ 20 · P7 · AQ · audio copié");
    expect(intentSummary({ usage: "share", priority: "size", audio: "light" })).toBe("CQ 31 · P5 · audio AAC 128k");
  });
});
