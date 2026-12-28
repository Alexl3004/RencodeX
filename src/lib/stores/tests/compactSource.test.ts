import { describe, it, expect } from "vitest";
import { isCompactSource, type CopyHintInput } from "../files/copyHint";

/** 1080p24, 24 minutes. */
const video = (codec_name: string, size_mb: number, extra: Partial<CopyHintInput> = {}): CopyHintInput => ({
  size_mb, duration_secs: 1440, fps: 24,
  streams: [{ index: 0, codec_type: "video", codec_name, language: "und", width: 1920, height: 1080 }],
  ...extra,
});

describe("source déjà compacte", () => {
  it("HEVC ou AV1 à faible débit seulement", () => {
    expect(isCompactSource(video("hevc", 400))).toBe(true);
    expect(isCompactSource(video("av1", 400))).toBe(true);
    expect(isCompactSource(video("h264", 400))).toBe(false);
  });

  it("un HEVC lourd garde un vrai gain à attendre", () => {
    expect(isCompactSource(video("hevc", 5000))).toBe(false);
  });

  it("débit incalculable : pas de gain promis", () => {
    expect(isCompactSource(video("hevc", 400, { fps: 0 }))).toBe(true);
  });
});
