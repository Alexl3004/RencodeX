import { describe, it, expect } from "vitest";
import { computeCopyHint, type CopyHintInput } from "../files/copyHint";

const video = (codec: string, width = 1920, height = 1080) => ({
  index: 0, codec_type: "video", codec_name: codec, language: "und", width, height,
});

const file = (over: Partial<CopyHintInput> = {}): CopyHintInput => ({
  size_mb: 300, duration_secs: 1440, fps: 23.976,
  streams: [video("av1")],
  ...over,
});

describe("computeCopyHint", () => {
  it("AV1 1080p à ~3,5 Mb/s → suggère la copie", () => {
    const h = computeCopyHint(file({ stream_extras: [{ index: 0, bit_rate: 3_500_000 }] }));
    expect(h.suggest).toBe(true);
    expect(h.reason).toContain("AV1");
  });

  it("HEVC à faible débit → suggère la copie", () => {
    const h = computeCopyHint(file({ streams: [video("hevc")], stream_extras: [{ index: 0, bit_rate: 4_000_000 }] }));
    expect(h.suggest).toBe(true);
    expect(h.reason).toContain("HEVC");
  });

  it("HEVC à très haut débit → pas de suggestion (le réencodage garde son intérêt)", () => {
    const h = computeCopyHint(file({ streams: [video("hevc")], stream_extras: [{ index: 0, bit_rate: 30_000_000 }] }));
    expect(h.suggest).toBe(false);
    expect(h.bpp).toBeGreaterThan(0.1);
  });

  it("codec détecté même sans suggestion (haut débit ou données manquantes)", () => {
    expect(computeCopyHint(file({ streams: [video("hevc")], stream_extras: [{ index: 0, bit_rate: 30_000_000 }] })).codec).toBe("HEVC");
    expect(computeCopyHint(file({ fps: 0 })).codec).toBe("AV1");
    expect(computeCopyHint(file({ streams: [video("h264")] })).codec).toBeNull();
  });

  it("H.264 → jamais de suggestion", () => {
    const h = computeCopyHint(file({ streams: [video("h264")], stream_extras: [{ index: 0, bit_rate: 1_000_000 }] }));
    expect(h.suggest).toBe(false);
  });

  it("repli sur le débit global puis sur taille/durée", () => {
    expect(computeCopyHint(file({ bit_rate: 3_000_000 })).suggest).toBe(true);
    // 300 Mo / 1440 s ≈ 1,75 Mb/s
    const h = computeCopyHint(file());
    expect(h.suggest).toBe(true);
    expect(h.bitrate).toBeGreaterThan(1_000_000);
  });

  it("4K : le seuil tient compte de la résolution", () => {
    const f = file({ streams: [video("hevc", 3840, 2160)], stream_extras: [{ index: 0, bit_rate: 15_000_000 }] });
    expect(computeCopyHint(f).suggest).toBe(true);
  });

  it("données manquantes → pas de suggestion, sans erreur", () => {
    expect(computeCopyHint(file({ streams: [] })).suggest).toBe(false);
    expect(computeCopyHint(file({ fps: 0 })).suggest).toBe(false);
    expect(computeCopyHint(file({ size_mb: 0, duration_secs: 0 })).suggest).toBe(false);
    expect(computeCopyHint(file({ streams: [{ ...video("av1"), width: undefined }] })).suggest).toBe(false);
  });
});
