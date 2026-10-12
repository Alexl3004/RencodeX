import { describe, it, expect } from "vitest";
import {
  pickContentProfile, pickPreset, sanitizeContentProfiles, profilesFromLegacyRules, defaultContentProfiles,
  stripLegacyKindRules,
} from "../encoding/contentProfiles";
import { defaultAutoRules, sanitizeAutoRules } from "../encoding/autoPreset";
import type { StreamInfo } from "../types";

const presets = [{ id: "quality" }, { id: "remux" }, { id: "fast" }];
const hevc1080: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "hevc", language: "", width: 1920, height: 1080 },
];
const h264_1080: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "h264", language: "", width: 1920, height: 1080 },
];
const base = {
  presets, rules: defaultAutoRules(), rulesEnabled: true,
  profiles: { anime: "fast", movie: "quality" }, profilesEnabled: true, profilesFirst: true,
};

describe("pickContentProfile", () => {
  it("retourne le préréglage du type, ou null", () => {
    expect(pickContentProfile("anime", { anime: "fast" }, presets)).toBe("fast");
    expect(pickContentProfile("series", { anime: "fast" }, presets)).toBeNull();
    expect(pickContentProfile(null, { anime: "fast" }, presets)).toBeNull();
  });
  it("ignore un préréglage supprimé", () => {
    expect(pickContentProfile("anime", { anime: "gone" }, presets)).toBeNull();
  });
});

describe("pickPreset — profils et règles source séparés", () => {
  it("profil d'abord : il l'emporte sur une règle source", () => {
    expect(pickPreset({ ...base, streams: hevc1080, kind: "anime" })).toBe("fast");        // HEVC → remux ignoré
  });
  it("règles d'abord : la règle source l'emporte", () => {
    expect(pickPreset({ ...base, streams: hevc1080, kind: "anime", profilesFirst: false })).toBe("remux");
  });
  it("pas de profil pour le type : retombe sur les règles source", () => {
    expect(pickPreset({ ...base, streams: h264_1080, kind: "series" })).toBe("quality");    // 1080p → quality
    expect(pickPreset({ ...base, streams: hevc1080, kind: "series" })).toBe("remux");
  });
  it("profils désactivés : seules les règles source comptent", () => {
    expect(pickPreset({ ...base, streams: hevc1080, kind: "anime", profilesEnabled: false })).toBe("remux");
  });
  it("règles source désactivées : seul le profil compte", () => {
    expect(pickPreset({ ...base, streams: hevc1080, kind: "anime", rulesEnabled: false })).toBe("fast");
    expect(pickPreset({ ...base, streams: hevc1080, kind: "series", rulesEnabled: false })).toBeNull();
  });
  it("tout désactivé → null", () => {
    expect(pickPreset({ ...base, streams: hevc1080, kind: "anime", rulesEnabled: false, profilesEnabled: false })).toBeNull();
  });
  it("type inconnu → le profil ne s'applique pas", () => {
    expect(pickPreset({ ...base, streams: h264_1080, kind: null })).toBe("quality");
  });
});

describe("sanitizeContentProfiles", () => {
  it("écarte types inconnus et ids invalides", () => {
    expect(sanitizeContentProfiles({ anime: "fast", docu: "x", movie: "", series: 3 })).toEqual({ anime: "fast" });
  });
  it("pas un objet → null", () => {
    expect(sanitizeContentProfiles(null)).toBeNull();
    expect(sanitizeContentProfiles([])).toBeNull();
    expect(sanitizeContentProfiles("x")).toBeNull();
  });
  it("défaut vide", () => {
    expect(defaultContentProfiles()).toEqual({});
  });
});

describe("migration depuis les règles « type de contenu » de la v1", () => {
  const legacy = [
    { id: "a", enabled: true, presetId: "fast", conditions: [{ kind: "contentKind", value: "anime" }] },
    { id: "b", enabled: true, presetId: "remux", conditions: [{ kind: "contentKind", value: "anime" }] },
    { id: "c", enabled: false, presetId: "quality", conditions: [{ kind: "contentKind", value: "movie" }] },
    { id: "d", enabled: true, presetId: "quality",
      conditions: [{ kind: "contentKind", value: "series" }, { kind: "resolution", value: "1080p" }] },
    { id: "e", enabled: true, presetId: "quality", conditions: [{ kind: "resolution", value: "1080p" }] },
  ];
  it("ne retient que les règles simples actives, la première par type", () => {
    expect(profilesFromLegacyRules(legacy)).toEqual({ anime: "fast" });
  });
  it("non-tableau → rien", () => {
    expect(profilesFromLegacyRules(undefined)).toEqual({});
  });
  it("les règles source n'acceptent plus le critère type (écartées au chargement)", () => {
    const out = sanitizeAutoRules(stripLegacyKindRules(legacy))!;
    expect(out.map((r) => r.id)).toEqual(["e"]);
  });
});
