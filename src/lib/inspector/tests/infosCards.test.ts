import { describe, expect, it } from "vitest";
import { levelLabel, sourceLines, trackSections } from "../infosCards";

const file = {
  path: "D:/a/x.mkv", filename: "x.mkv", container: "matroska,webm", size_mb: 1382, bit_rate: 8_180_000, duration_secs: 1420,
  chapters: [{}, {}, {}] as never, fps: 23.976, hdr_format: "",
  streams: [
    { index: 0, codec_type: "video", codec_name: "h264", language: "und", width: 1920, height: 1080 },
    { index: 1, codec_type: "audio", codec_name: "aac", language: "jpn", channels: 2 },
    { index: 2, codec_type: "subtitle", codec_name: "ass", language: "fre" },
  ],
  stream_extras: [
    { index: 0, profile: "High", level: 41, bit_depth: 8, pix_fmt: "yuv420p", display_aspect_ratio: "16:9" },
    { index: 1, profile: "LC", sample_rate: 48000, bit_rate: 189_000, default_flag: true },
    { index: 2, default_flag: true },
  ],
};

describe("infosCards", () => {
  it("formate le niveau H.264 / HEVC", () => {
    expect(levelLabel("h264", 41)).toBe("4.1");
    expect(levelLabel("hevc", 120)).toBe("4.0");
    expect(levelLabel("av1", 8)).toBe("");
  });
  it("décrit la source en quatre lignes", () => {
    const l = sourceLines(file);
    expect(l.map((x) => x.label)).toEqual(["Chemin", "Conteneur", "Durée", "Vidéo"]);
    expect(l[2].value).toBe("23 min 40 s, 3 chapitres");
  });
  it("fait une carte par piste", () => {
    const s = trackSections(file);
    expect(s.map((x) => x.label)).toEqual(["Vidéo", "Audio", "Sous-titres"]);
    expect(s[0].cards[0].title).toBe("AVC (H.264) High@L4.1");
    expect(s[0].cards[0].rows[0]).toEqual({ label: "Image", value: "1920×1080 · 16:9 · 23,976 i/s" });
    expect(s[1].cards[0]).toMatchObject({ title: "Japonais · AAC LC", aside: "Défaut" });
    expect(s[1].cards[0].rows[0].value).toBe("2.0 · 48 kHz · 189 kb/s");
    expect(s[2].cards[0]).toMatchObject({ title: "Français · ASS", aside: "Défaut", rows: [] });
  });
});
