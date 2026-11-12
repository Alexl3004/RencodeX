import { describe, it, expect } from "vitest";
import { autoTrackTitle, normalizedAudioTitle, refreshCodecInTitle, videoResolutionLabel } from "../encoding/trackTitles";
import type { StreamInfo } from "../types";

const audio = (title: string, codec = "flac", channels = 2): StreamInfo =>
  ({ index: 1, codec_type: "audio", codec_name: codec, language: "jpn", title, channels }) as StreamInfo;
const sub = (title: string, codec = "ass"): StreamInfo =>
  ({ index: 2, codec_type: "subtitle", codec_name: codec, language: "fre", title }) as StreamInfo;

describe("refreshCodecInTitle (miroir de refresh_codec_in_title)", () => {
  it("FLAC → AAC", () => expect(refreshCodecInTitle("JP FLAC 2.0", "flac", "aac")).toBe("JP AAC 2.0"));
  it("alias long d'abord, insensible à la casse", () =>
    expect(refreshCodecInTitle("EN dts-hd ma 7.1", "dts", "ac3")).toBe("EN AC3 7.1"));
  it("DD+ (eac3)", () => expect(refreshCodecInTitle("FR DD+ 5.1", "eac3", "aac")).toBe("FR AAC 5.1"));
  it("sous-titres ASS → SRT", () => expect(refreshCodecInTitle("FR ASS", "ass", "srt")).toBe("FR SRT"));
  it("accents conservés", () =>
    expect(refreshCodecInTitle("Français FLAC 2.0", "flac", "opus")).toBe("Français Opus 2.0"));
  it("rien à changer", () => {
    expect(refreshCodecInTitle("JP AAC 2.0", "aac", "aac")).toBeNull();
    expect(refreshCodecInTitle("Français 5.1", "flac", "aac")).toBeNull();
    expect(refreshCodecInTitle("JP FLAC 2.0", "flac", "mov_text")).toBeNull();
    expect(refreshCodecInTitle("JP DTSX 2.0", "dts", "aac")).toBeNull();
    expect(refreshCodecInTitle("", "flac", "aac")).toBeNull();
    expect(refreshCodecInTitle("JP FLAC", "inconnu", "aac")).toBeNull();
  });
});

describe("normalizedAudioTitle", () => {
  it("langue + canaux", () => expect(normalizedAudioTitle("fre", 6)).toBe("Français 5.1"));
  it("canaux inconnus → langue seule", () => expect(normalizedAudioTitle("eng", undefined)).toBe("Anglais"));
  it("langue inconnue → null", () => expect(normalizedAudioTitle("und", 2)).toBeNull());
  it("variante régionale nommée (miroir de regional_display_name)", () => {
    expect(normalizedAudioTitle("fre", 6, "CA")).toBe("Français canadien 5.1");
    expect(normalizedAudioTitle("fre", 2, "ca")).toBe("Français canadien 2.0");
    expect(normalizedAudioTitle("fre", undefined, "CH")).toBe("Français suisse");
  });
  it("région sans nom propre → langue seule", () => {
    expect(normalizedAudioTitle("fre", 6, "FR")).toBe("Français 5.1");
    expect(normalizedAudioTitle("eng", 2, "CA")).toBe("Anglais 2.0");
  });
});

describe("autoTrackTitle", () => {
  const reenc = { action: "reencode", targetCodec: "aac" } as const;
  const copy = { action: "copy", targetCodec: "aac" } as const;

  it("keep + ré-encodage : le codec du titre suit le préréglage", () =>
    expect(autoTrackTitle(audio("JP FLAC 2.0"), { lang: "jpn", mode: "keep", audioRule: reenc })).toBe("JP AAC 2.0"));
  it("keep + copie : titre inchangé", () =>
    expect(autoTrackTitle(audio("JP FLAC 2.0"), { lang: "jpn", mode: "keep", audioRule: copy })).toBe("JP FLAC 2.0"));
  it("clear : titre vide", () =>
    expect(autoTrackTitle(audio("JP FLAC 2.0"), { lang: "jpn", mode: "clear", audioRule: reenc })).toBe(""));
  it("normalize : Langue + canaux", () =>
    expect(autoTrackTitle(audio("JP FLAC 2.0"), { lang: "jpn", mode: "normalize", audioRule: reenc })).toBe("Japonais 2.0"));
  it("normalize + langue inconnue : titre source, codec mis à jour", () =>
    expect(autoTrackTitle(audio("JP FLAC 2.0"), { lang: "und", mode: "normalize", audioRule: reenc })).toBe("JP AAC 2.0"));
  it("sous-titre converti", () =>
    expect(
      autoTrackTitle(sub("FR ASS"), { lang: "fre", mode: "clear", subtitleRule: { action: "convert", targetCodec: "srt" } }),
    ).toBe("FR SRT"));
  it("sous-titre copié ou titre vide : inchangé", () => {
    expect(autoTrackTitle(sub("FR ASS"), { lang: "fre", mode: "keep", subtitleRule: { action: "copy", targetCodec: "srt" } })).toBe("FR ASS");
    expect(autoTrackTitle(sub(""), { lang: "fre", mode: "keep" })).toBe("");
  });
});

describe("videoResolutionLabel (miroir de video_resolution_label)", () => {
  it("la largeur prime : un film en scope garde sa classe", () => {
    expect(videoResolutionLabel(1920, 800)).toBe("1080p");
    expect(videoResolutionLabel(3840, 1600)).toBe("2160p");
    expect(videoResolutionLabel(1280, 536)).toBe("720p");
    expect(videoResolutionLabel(2560, 1440)).toBe("1440p");
  });
  it("SD : 576p (PAL) ou 480p", () => {
    expect(videoResolutionLabel(720, 576)).toBe("576p");
    expect(videoResolutionLabel(720, 480)).toBe("480p");
  });
  it("largeur inconnue → hauteur ; rien → null", () => {
    expect(videoResolutionLabel(undefined, 360)).toBe("360p");
    expect(videoResolutionLabel(undefined, undefined)).toBeNull();
  });
});
