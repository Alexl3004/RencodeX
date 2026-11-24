import { describe, expect, it } from "vitest";
import { advancedSummary, type AdvancedSummaryInput } from "../advancedSummary";
import type { StreamInfo } from "#lib/stores/types";

const streams: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "h264", language: "und", width: 1920, height: 1080 },
  { index: 1, codec_type: "audio", codec_name: "aac", language: "jpn" },
  { index: 2, codec_type: "subtitle", codec_name: "ass", language: "fre" },
];
const file = { streams, fps: 23.976, chapters: [{ start: 0, end: 81, title: "Chapter 1" }, { start: 81, end: 171, title: "Intro" }] } as unknown as AdvancedSummaryInput["file"];
const base: AdvancedSummaryInput = { file, targetCount: 1, videoMode: "encode", videoCodec: "hevc", preset: "p5", crf: 28 };

describe("advancedSummary", () => {
  it("résume les pistes de la source", () => {
    expect(advancedSummary("infos", base)).toBe("H264 · 1920×1080 · 23,976 i/s · 1 audio · 1 sous-titre");
  });
  it("compte les chapitres et dit d'où ils viennent", () => {
    expect(advancedSummary("chapitre", base)).toBe("2 chapitres · liste d'origine");
    expect(advancedSummary("chapitre", { ...base, file: { ...file!, custom_chapters: [] } })).toBe("Tous les chapitres retirés");
  });
  it("résume la commande ou annonce la copie vidéo", () => {
    expect(advancedSummary("commande", base)).toBe("hevc_nvenc · p5 · cq 28");
    expect(advancedSummary("commande", { ...base, videoMode: "copy" })).toBe("Copie vidéo (sans ré-encodage)");
  });
  it("résume la configuration sans dossier en multi", () => {
    const i = { ...base, profileLabel: "Animé", presetLabel: "Équilibré", outputDir: "D:/Anime" };
    expect(advancedSummary("configuration", i)).toBe("Animé · Équilibré · D:/Anime");
    expect(advancedSummary("configuration", { ...i, file: null, targetCount: 3 })).toBe("Animé · Équilibré");
    expect(advancedSummary("infos", { ...i, file: null, targetCount: 3 })).toBe("3 fichiers");
  });
  it("retombe sur un libellé générique sans découpage du nom", () => {
    expect(advancedSummary("analyse", base)).toBe("Découpage du nom de fichier");
  });
});
