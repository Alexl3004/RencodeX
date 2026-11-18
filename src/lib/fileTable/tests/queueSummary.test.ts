import { describe, expect, it } from "vitest";
import type { AppFile } from "#lib/stores/types";
import { longDuration, queueSummary } from "#lib/fileTable/queueSummary";

const f = (codec: string, height: number, secs: number, mb: number) =>
  ({ streams: [{ index: 0, codec_type: "video", codec_name: codec, language: "", width: height * 16 / 9, height }], duration_secs: secs, size_mb: mb }) as unknown as AppFile;

describe("queueSummary", () => {
  it("résume volume, durée, définitions et codecs", () => {
    const s = queueSummary([f("hevc", 1080, 1440, 300), f("hevc", 1080, 1440, 300), f("h264", 720, 1500, 200)]);
    expect(s.duration).toBe("1 h 13 min");
    expect(s.resolutions).toBe("1080p ×2 · 720p ×1");
    expect(s.codecs).toBe("HEVC ×2 · H.264 ×1");
    expect(s.size).toMatch(/^800/);
  });
  it("reste vide sans information", () => {
    expect(queueSummary([])).toEqual({ size: "", duration: "", resolutions: "", codecs: "" });
    expect(longDuration(120)).toBe("2 min");
    expect(longDuration(7200)).toBe("2 h");
  });
});
