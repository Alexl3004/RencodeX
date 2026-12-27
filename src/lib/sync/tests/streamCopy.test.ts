import { describe, expect, it } from "vitest";
import type { PlaybackProbe } from "#lib/subtitles/playbackModel";
import { copyCodec, planCopy } from "../streamCopy";

const probe = (o: Partial<PlaybackProbe> = {}): PlaybackProbe => ({
  video_codec: "h264", audio_codecs: ["ac3"], audio_tracks: [{ index: 0, codec: "ac3", language: "fra", channels: 6, bits: null }],
  container: "matroska,webm", duration: 1440, start_time: 0, has_audio: true,
  video_profile: "High", video_level: 40, pix_fmt: "yuv420p", bit_rate: 8_000_000, ...o,
});

describe("copyCodec", () => {
  it("H.264 : profil et niveau en hexadécimal", () => {
    expect(copyCodec(probe())).toBe("avc1.640028");
    expect(copyCodec(probe({ video_profile: "Main", video_level: 41 }))).toBe("avc1.4D4029");
    expect(copyCodec(probe({ video_profile: "Constrained Baseline", video_level: 30 }))).toBe("avc1.42E01E");
  });
  it("H.264 10 bits ou inconnu : pas de copie", () => {
    expect(copyCodec(probe({ video_profile: "High 10", pix_fmt: "yuv420p10le" }))).toBeNull();
    expect(copyCodec(probe({ pix_fmt: "yuv444p" }))).toBeNull();
    expect(copyCodec(probe({ video_level: -99 }))).toBeNull();
    expect(copyCodec(probe({ video_profile: undefined, video_level: undefined, pix_fmt: undefined }))).toBeNull();
  });
  it("HEVC et AV1", () => {
    expect(copyCodec(probe({ video_codec: "hevc", video_profile: "Main 10", video_level: 120, pix_fmt: "yuv420p10le" }))).toBe("hvc1.2.4.L120.B0");
    expect(copyCodec(probe({ video_codec: "av1", video_profile: "Main", video_level: 8, pix_fmt: "yuv420p10le" }))).toBe("av01.0.08M.10");
    expect(copyCodec(probe({ video_codec: "mpeg2video" }))).toBeNull();
  });
});

describe("planCopy", () => {
  it("demande à la WebView, avec ou sans audio", () => {
    const asked: string[] = [];
    planCopy(probe(), (m) => { asked.push(m); return true; });
    planCopy(probe({ audio_tracks: [] }), (m) => { asked.push(m); return true; });
    expect(asked).toEqual(['video/mp4; codecs="avc1.640028, mp4a.40.2"', 'video/mp4; codecs="avc1.640028"']);
    expect(planCopy(probe(), () => false)).toBeNull();
  });
  it("avance selon le débit, pas de copie au-delà de 60 Mbit/s", () => {
    expect(planCopy(probe({ bit_rate: 2_000_000 }), () => true)?.aheadSec).toBe(60);
    expect(planCopy(probe({ bit_rate: 40_000_000 }), () => true)?.aheadSec).toBe(10);
    expect(planCopy(probe({ bit_rate: 80_000_000 }), () => true)).toBeNull();
  });
});
