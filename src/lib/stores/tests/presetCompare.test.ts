import { describe, it, expect } from "vitest";
import { comparePresets, crfBand, audioSummary } from "../encoding/presetCompare";
import type { EncodePreset } from "../types";

const base: EncodePreset = {
  id: "x", label: "X", crf: 28, preset: "p5", videoMode: "encode",
  audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
  aqStrength: 8, multipass: "disabled",
};
const get = (rows: ReturnType<typeof comparePresets>, id: string) => rows.find((r) => r.id === id)!;

describe("comparePresets", () => {
  it("deux préréglages identiques : aucune différence", () => {
    expect(comparePresets(base, { ...base, id: "y" }).some((r) => r.diff)).toBe(false);
  });

  it("repère CRF, vitesse, multipass et conteneur différents", () => {
    const r = comparePresets(base, { ...base, crf: 20, preset: "p7", multipass: "fullres", container: "mp4" });
    expect(get(r, "crf")).toMatchObject({ a: "28 · Web / Mobile", b: "20 · Archivage", diff: true });
    expect(get(r, "speed").b).toBe("P7 · Très lent");
    expect(get(r, "multipass").b).toBe("Pleine résolution");
    expect(get(r, "container")).toMatchObject({ a: "Inchangé", b: "MP4", diff: true });
    expect(get(r, "audio").diff).toBe(false);
  });

  it("compare les métadonnées de sortie (« Inchangé » tant que le préréglage n'en embarque pas)", () => {
    const r = comparePresets(base, { ...base, titleMode: "clear", encoderTag: "rencodex" });
    expect(get(r, "metadata")).toMatchObject({
      a: "Inchangé",
      b: "Titre vidé · Encodeur RenCodeX",
      diff: true,
    });
    // identiques → pas de différence
    expect(get(comparePresets(base, { ...base, id: "y" }), "metadata").diff).toBe(false);
    const both = { ...base, titleMode: "keep", encoderTag: "ffmpeg" } as EncodePreset;
    expect(get(comparePresets(both, { ...both, id: "z" }), "metadata").diff).toBe(false);
    // « Inchangé » ≠ « conserver explicitement » : l'un laisse les réglages globaux décider.
    expect(get(comparePresets(base, both), "metadata").diff).toBe(true);
  });

  it("compare aussi les titres de pistes et les chapitres quand ils sont embarqués", () => {
    const withTracks = { ...base, titleMode: "keep", encoderTag: "ffmpeg", trackTitleMode: "normalize", chaptersMode: "remove" } as EncodePreset;
    const legacy = { ...base, titleMode: "keep", encoderTag: "ffmpeg" } as EncodePreset;
    const r = comparePresets(legacy, withTracks);
    expect(get(r, "metadata")).toMatchObject({
      a: "Titre conservé · Encodeur FFmpeg",
      b: "Titre conservé · Encodeur FFmpeg · Titres pistes normalisés · Chapitres supprimés",
      diff: true,
    });
  });

  it("en mode copie, les réglages vidéo valent « — »", () => {
    const r = comparePresets(base, { ...base, videoMode: "copy" });
    expect(get(r, "mode").diff).toBe(true);
    expect(get(r, "crf").b).toBe("—");
    expect(get(r, "aq").b).toBe("—");
  });

  it("compare l'audio (copie vs réencodage)", () => {
    const re = { ...base, audioCodecRules: { aac: { action: "reencode", targetCodec: "aac" } } } as EncodePreset;
    expect(get(comparePresets(base, re), "audio")).toMatchObject({ a: "Audio copy", b: "Audio AAC 192k", diff: true });
  });
});

describe("helpers", () => {
  it("crfBand couvre les bornes", () => {
    expect(crfBand(17)).toBe("Quasi sans perte");
    expect(crfBand(20)).toBe("Archivage");
    expect(crfBand(24)).toBe("Général");
    expect(crfBand(30)).toBe("Compact");
  });
  it("audioSummary : vide = copie", () => {
    expect(audioSummary(undefined, 192)).toBe("Audio copy");
  });
});


describe("comparePresets — Dolby Vision", () => {
  it("distingue préservé, non préservé et inchangé", () => {
    const r = comparePresets({ ...base, preserveDv: true }, { ...base, preserveDv: false });
    expect(get(r, "dv")).toMatchObject({ a: "Préservé", b: "Non préservé", diff: true });
    expect(get(comparePresets(base, base), "dv")).toMatchObject({ a: "Inchangé", b: "Inchangé", diff: false });
  });
});