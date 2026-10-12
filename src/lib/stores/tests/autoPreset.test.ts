import { describe, it, expect } from "vitest";
import {
  resolutionBucket, codecBucket, sourceVideoInfo, pickAutoPreset,
  sanitizeAutoRules, defaultAutoRules, audioCodecBucket, sourceInfo, type AutoPresetRule,
  shadowedBy, sameRules, moveRule,
} from "../encoding/autoPreset";
import type { StreamInfo } from "../types";

const video = (codec_name: string, width: number, height: number, audio: string[] = ["aac"]): StreamInfo[] => [
  { index: 0, codec_type: "video", codec_name, language: "", width, height },
  ...audio.map((a, i) => ({ index: i + 1, codec_type: "audio", codec_name: a, language: "eng" })),
];
const rule = (id: string, presetId: string, ...conditions: AutoPresetRule["conditions"]): AutoPresetRule =>
  ({ id, enabled: true, conditions, presetId });
const presets = [{ id: "quality" }, { id: "remux" }, { id: "fast" }];

describe("resolutionBucket", () => {
  it("classe les résolutions usuelles", () => {
    expect(resolutionBucket(3840, 2160)).toBe("2160p");
    expect(resolutionBucket(1920, 1080)).toBe("1080p");
    expect(resolutionBucket(1280, 720)).toBe("720p");
    expect(resolutionBucket(720, 480)).toBe("480p");
  });
  it("garde le 1080p pour un film rogné (1920×800)", () => {
    expect(resolutionBucket(1920, 800)).toBe("1080p");
  });
  it("inconnu → null", () => {
    expect(resolutionBucket(undefined, undefined)).toBeNull();
    expect(resolutionBucket(0, 0)).toBeNull();
  });
});

describe("codecBucket", () => {
  it("normalise les alias", () => {
    expect(codecBucket("h265")).toBe("hevc");
    expect(codecBucket("HEVC")).toBe("hevc");
    expect(codecBucket("avc1")).toBe("h264");
    expect(codecBucket("av1")).toBe("av1");
    expect(codecBucket("")).toBeNull();
  });
});

describe("pickAutoPreset", () => {
  const rules = defaultAutoRules();

  it("règles par défaut : HEVC → Copie, 1080p → Haute qualité", () => {
    expect(pickAutoPreset(video("hevc", 1920, 1080), rules, presets)).toBe("remux");
    expect(pickAutoPreset(video("h264", 1920, 1080), rules, presets)).toBe("quality");
    expect(pickAutoPreset(video("h264", 1280, 720), rules, presets)).toBeNull();
  });
  it("la première règle correspondante l'emporte", () => {
    const r: AutoPresetRule[] = [
      rule("a", "quality", { kind: "resolution", value: "1080p" }),
      rule("b", "remux", { kind: "codec", value: "hevc" }),
    ];
    expect(pickAutoPreset(video("hevc", 1920, 1080), r, presets)).toBe("quality");
  });
  it("ignore les règles désactivées et celles dont le préréglage n'existe plus", () => {
    const r: AutoPresetRule[] = [
      { ...rule("a", "remux", { kind: "codec", value: "hevc" }), enabled: false },
      rule("b", "gone", { kind: "codec", value: "hevc" }),
      rule("c", "fast", { kind: "codec", value: "hevc" }),
    ];
    expect(pickAutoPreset(video("hevc", 1920, 1080), r, presets)).toBe("fast");
  });
  it("sans flux vidéo → null", () => {
    expect(pickAutoPreset([], rules, presets)).toBeNull();
    expect(sourceVideoInfo([])).toEqual({ resolution: null, codec: null });
  });
});

describe("conditions combinées (ET) et codec audio", () => {
  const hevcAac = [rule("r", "remux", { kind: "codec", value: "hevc" }, { kind: "audioCodec", value: "aac" })];

  it("exige TOUTES les conditions", () => {
    expect(pickAutoPreset(video("hevc", 1920, 1080, ["aac"]), hevcAac, presets)).toBe("remux");
    expect(pickAutoPreset(video("hevc", 1920, 1080, ["dts"]), hevcAac, presets)).toBeNull();
    expect(pickAutoPreset(video("h264", 1920, 1080, ["aac"]), hevcAac, presets)).toBeNull();
  });
  it("le codec audio correspond si AU MOINS une piste l'utilise", () => {
    expect(pickAutoPreset(video("h264", 1280, 720, ["dts", "ac3"]), [rule("r", "fast", { kind: "audioCodec", value: "ac3" })], presets)).toBe("fast");
  });
  it("trois critères : résolution + codec vidéo + codec audio", () => {
    const r = [rule("r", "quality",
      { kind: "resolution", value: "1080p" }, { kind: "codec", value: "h264" }, { kind: "audioCodec", value: "dts" })];
    expect(pickAutoPreset(video("h264", 1920, 1080, ["dts"]), r, presets)).toBe("quality");
    expect(pickAutoPreset(video("h264", 1280, 720, ["dts"]), r, presets)).toBeNull();
  });
  it("une règle sans condition ne correspond jamais", () => {
    expect(pickAutoPreset(video("hevc", 1920, 1080), [rule("r", "remux")], presets)).toBeNull();
  });
  it("normalise les codecs audio (pcm_s16le → pcm) et liste les pistes", () => {
    expect(audioCodecBucket("pcm_s24le")).toBe("pcm");
    expect(audioCodecBucket("EAC3")).toBe("eac3");
    expect(sourceInfo(video("hevc", 1920, 1080, ["aac", "aac", "dts"])).audioCodecs).toEqual(["aac", "dts"]);
  });
});

describe("sanitizeAutoRules", () => {
  it("migre l'ancien format à critère unique vers une condition", () => {
    const out = sanitizeAutoRules([{ id: "old", enabled: true, kind: "codec", value: "hevc", presetId: "remux" }])!;
    expect(out).toEqual([rule("old", "remux", { kind: "codec", value: "hevc" })]);
  });
  it("écarte les conditions invalides et les règles qui n'en ont plus", () => {
    const out = sanitizeAutoRules([
      { id: "a", presetId: "p", conditions: [{ kind: "codec", value: "hevc" }, { kind: "zzz", value: "1" }] },
      { id: "b", presetId: "p", conditions: [{ kind: "zzz", value: "1" }] },
    ])!;
    expect(out).toHaveLength(1);
    expect(out[0].conditions).toEqual([{ kind: "codec", value: "hevc" }]);
  });
  it("non-tableau → null (= règles par défaut)", () => {
    expect(sanitizeAutoRules(undefined)).toBeNull();
    expect(sanitizeAutoRules(null)).toBeNull();
  });
  it("écarte les entrées invalides et dédoublonne les ids", () => {
    const out = sanitizeAutoRules([
      { id: "x", conditions: [{ kind: "codec", value: "hevc" }], presetId: "remux" },
      { id: "x", conditions: [{ kind: "resolution", value: "1080p" }], presetId: "quality", enabled: false },
      { id: "y", conditions: [{ kind: "nope", value: "1" }], presetId: "p" },
      "junk",
    ])!;
    expect(out).toHaveLength(2);
    expect(new Set(out.map((r) => r.id)).size).toBe(2);
    expect(out[0].enabled).toBe(true);
    expect(out[1].enabled).toBe(false);
  });
  it("un tableau vide reste vide (l'utilisateur a supprimé toutes les règles)", () => {
    expect(sanitizeAutoRules([])).toEqual([]);
  });
});

describe("shadowedBy (règle jamais atteinte)", () => {
  const hevc = { kind: "codec", value: "hevc" } as const;
  const p1080 = { kind: "resolution", value: "1080p" } as const;
  const aac = { kind: "audioCodec", value: "aac" } as const;

  it("une règle plus générale placée avant masque la plus précise", () => {
    const r = [rule("a", "remux", hevc), rule("b", "quality", hevc, p1080)];
    expect(shadowedBy(r, 0, presets)).toBe(-1);
    expect(shadowedBy(r, 1, presets)).toBe(0);
  });
  it("l'inverse ne masque rien : la plus précise avant la plus générale est valide", () => {
    const r = [rule("a", "quality", hevc, p1080), rule("b", "remux", hevc)];
    expect(shadowedBy(r, 1, presets)).toBe(-1);
  });
  it("un doublon exact est masqué, alias de codec compris (h265 = hevc)", () => {
    const r = [rule("a", "remux", hevc), rule("b", "fast", { kind: "codec", value: "h265" })];
    expect(shadowedBy(r, 1, presets)).toBe(0);
  });
  it("ignore les règles désactivées ou au préréglage introuvable", () => {
    const off = { ...rule("a", "remux", hevc), enabled: false };
    expect(shadowedBy([off, rule("b", "fast", hevc)], 1, presets)).toBe(-1);
    expect(shadowedBy([rule("a", "gone", hevc), rule("b", "fast", hevc)], 1, presets)).toBe(-1);
  });
  it("une règle désactivée n'est jamais signalée", () => {
    const r = [rule("a", "remux", hevc), { ...rule("b", "fast", hevc), enabled: false }];
    expect(shadowedBy(r, 1, presets)).toBe(-1);
  });
  it("des critères différents ne se masquent pas", () => {
    const r = [rule("a", "remux", hevc, aac), rule("b", "fast", hevc)];
    expect(shadowedBy(r, 1, presets)).toBe(-1);
  });
});

describe("sameRules / moveRule", () => {
  it("détecte le retour aux règles par défaut", () => {
    expect(sameRules(defaultAutoRules(), defaultAutoRules())).toBe(true);
    const edited = defaultAutoRules();
    edited[0].conditions[0].value = "av1";
    expect(sameRules(edited, defaultAutoRules())).toBe(false);
    expect(sameRules([], defaultAutoRules())).toBe(false);
  });
  it("déplace une règle sans muter la liste d'origine", () => {
    const base = [rule("a", "x"), rule("b", "x"), rule("c", "x")];
    expect(moveRule(base, 0, 2).map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(moveRule(base, 2, 0).map((r) => r.id)).toEqual(["c", "a", "b"]);
    expect(base.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
  it("ignore les indices invalides", () => {
    const base = [rule("a", "x"), rule("b", "x")];
    expect(moveRule(base, 0, 5).map((r) => r.id)).toEqual(["a", "b"]);
    expect(moveRule(base, -1, 0).map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("critère « type de contenu »", () => {
  const src = video("h264", 1920, 1080);
  const anime = rule("k-anime", "fast", { kind: "contentKind", value: "anime" });
  const movie = rule("k-movie", "remux", { kind: "contentKind", value: "movie" });

  it("attribue le préréglage du type correspondant", () => {
    expect(pickAutoPreset(src, [anime, movie], presets, "anime")).toBe("fast");
    expect(pickAutoPreset(src, [anime, movie], presets, "movie")).toBe("remux");
    expect(pickAutoPreset(src, [anime, movie], presets, "series")).toBeNull();
  });
  it("type inconnu (non fourni) → ne correspond jamais", () => {
    expect(pickAutoPreset(src, [anime], presets)).toBeNull();
    expect(pickAutoPreset(src, [anime], presets, null)).toBeNull();
  });
  it("se combine en ET avec la résolution", () => {
    const r = [rule("c", "fast", { kind: "contentKind", value: "anime" }, { kind: "resolution", value: "1080p" })];
    expect(pickAutoPreset(src, r, presets, "anime")).toBe("fast");
    expect(pickAutoPreset(video("h264", 1280, 720), r, presets, "anime")).toBeNull();
    expect(pickAutoPreset(src, r, presets, "movie")).toBeNull();
  });
  it("l'ordre décide : une règle de type en tête passe devant 1080p → Haute qualité", () => {
    const rules = [anime, rule("q", "quality", { kind: "resolution", value: "1080p" })];
    expect(pickAutoPreset(src, rules, presets, "anime")).toBe("fast");
    expect(pickAutoPreset(src, rules, presets, "movie")).toBe("quality");
  });
  it("une règle 1080p placée avant masque la règle de type seule", () => {
    const rules = [rule("q", "quality", { kind: "resolution", value: "1080p" }), anime];
    expect(pickAutoPreset(src, rules, presets, "anime")).toBe("quality");
  });
  it("sourceInfo expose le type", () => {
    expect(sourceInfo(src, "series").contentKind).toBe("series");
    expect(sourceInfo(src).contentKind).toBeNull();
  });
  it("sanitizeAutoRules accepte les types valides et écarte les valeurs inconnues", () => {
    const out = sanitizeAutoRules([
      { id: "a", presetId: "fast", conditions: [{ kind: "contentKind", value: "anime" }] },
      { id: "b", presetId: "fast", conditions: [{ kind: "contentKind", value: "documentaire" }] },
    ])!;
    expect(out).toHaveLength(1);
    expect(out[0].conditions).toEqual([{ kind: "contentKind", value: "anime" }]);
  });
  it("shadowedBy : « anime » seul masque « anime + 1080p » placé après", () => {
    const rules = [anime, rule("c", "quality", { kind: "contentKind", value: "anime" }, { kind: "resolution", value: "1080p" })];
    expect(shadowedBy(rules, 1, presets)).toBe(0);
    expect(shadowedBy(rules, 0, presets)).toBe(-1);
  });
  it("les règles par défaut n'utilisent pas le type (comportement inchangé)", () => {
    expect(defaultAutoRules().flatMap((r) => r.conditions).some((c) => c.kind === "contentKind")).toBe(false);
  });
});
