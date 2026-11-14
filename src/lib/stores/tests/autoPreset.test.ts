import { describe, it, expect } from "vitest";
import { resolutionBucket, sourceVideoInfo, pickAutoPreset, sanitizeAutoRules, sanitizeAutoFallback, serializeAutoRules, defaultAutoRules, type AutoPresetRule } from "../encoding/autoPreset";
import type { StreamInfo } from "../types";

const video = (codec_name: string, width: number, height: number, audio: string[] = ["aac"]): StreamInfo[] => [
  { index: 0, codec_type: "video", codec_name, language: "", width, height },
  ...audio.map((a, i) => ({ index: i + 1, codec_type: "audio", codec_name: a, language: "eng" })),
];
const rule = (id: string, presetId: string, ...conditions: AutoPresetRule["conditions"]): AutoPresetRule =>
  ({ id, enabled: true, conditions, presetId });
const presets = [{ id: "quality" }, { id: "remux" }, { id: "fast" }];

describe("resolutionBucket", () => {
  it("resolutionBucket", () => {
    // classe les résolutions usuelles
    {
      expect(resolutionBucket(3840, 2160)).toBe("2160p");
      expect(resolutionBucket(1920, 1080)).toBe("1080p");
      expect(resolutionBucket(1280, 720)).toBe("720p");
      expect(resolutionBucket(720, 480)).toBe("480p");
    }
    // garde le 1080p pour un film rogné (1920×800)
    {
      expect(resolutionBucket(1920, 800)).toBe("1080p");
    }
  });
});


describe("pickAutoPreset", () => {
  const rules = defaultAutoRules();

  it("pickAutoPreset", () => {
    // règles par défaut : HEVC → Copie, 1080p → Haute qualité
    {
      expect(pickAutoPreset(video("hevc", 1920, 1080), rules, presets)).toBe("remux");
      expect(pickAutoPreset(video("h264", 1920, 1080), rules, presets)).toBe("quality");
      expect(pickAutoPreset(video("h264", 1280, 720), rules, presets)).toBeNull();
    }
    // la première règle correspondante l'emporte
    {
      const r: AutoPresetRule[] = [
        rule("a", "quality", { kind: "resolution", value: "1080p" }),
        rule("b", "remux", { kind: "codec", value: "hevc" }),
      ];
      expect(pickAutoPreset(video("hevc", 1920, 1080), r, presets)).toBe("quality");
    }
    // ignore les règles désactivées et celles dont le préréglage n'existe plus
    {
      const r: AutoPresetRule[] = [
        { ...rule("a", "remux", { kind: "codec", value: "hevc" }), enabled: false },
        rule("b", "gone", { kind: "codec", value: "hevc" }),
        rule("c", "fast", { kind: "codec", value: "hevc" }),
      ];
      expect(pickAutoPreset(video("hevc", 1920, 1080), r, presets)).toBe("fast");
    }
    // sans flux vidéo → null
    {
      expect(pickAutoPreset([], rules, presets)).toBeNull();
      expect(sourceVideoInfo([])).toEqual({ resolution: null, codec: null });
    }
  });
});

describe("conditions combinées (ET) et codec audio", () => {
  const hevcAac = [rule("r", "remux", { kind: "codec", value: "hevc" }, { kind: "audioCodec", value: "aac" })];

  it("conditions combinées (ET) et codec audio", () => {
    // exige TOUTES les conditions
    {
      expect(pickAutoPreset(video("hevc", 1920, 1080, ["aac"]), hevcAac, presets)).toBe("remux");
      expect(pickAutoPreset(video("hevc", 1920, 1080, ["dts"]), hevcAac, presets)).toBeNull();
      expect(pickAutoPreset(video("h264", 1920, 1080, ["aac"]), hevcAac, presets)).toBeNull();
    }
    // une règle sans condition ne correspond jamais
    {
      expect(pickAutoPreset(video("hevc", 1920, 1080), [rule("r", "remux")], presets)).toBeNull();
    }
  });
});

describe("sanitizeAutoRules", () => {
  it("sanitizeAutoRules", () => {
    // migre l'ancien format à critère unique vers une condition
    {
      const out = sanitizeAutoRules([{ id: "old", enabled: true, kind: "codec", value: "hevc", presetId: "remux" }])!;
      expect(out).toEqual([rule("old", "remux", { kind: "codec", value: "hevc" })]);
    }
    // écarte les conditions invalides et les règles qui n'en ont plus
    {
      const out = sanitizeAutoRules([
        { id: "a", presetId: "p", conditions: [{ kind: "codec", value: "hevc" }, { kind: "zzz", value: "1" }] },
        { id: "b", presetId: "p", conditions: [{ kind: "zzz", value: "1" }] },
      ])!;
      expect(out).toHaveLength(1);
      expect(out[0].conditions).toEqual([{ kind: "codec", value: "hevc" }]);
    }
    // écarte les entrées invalides et dédoublonne les ids
    {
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
    }
  });
});



describe("préréglage « Sinon »", () => {
  const rules = [rule("hevc", "remux", { kind: "codec", value: "hevc" })];
  it("s'applique quand aucune règle ne correspond, jamais avant une règle", () => {
    expect(pickAutoPreset(video("h264", 1920, 1080), rules, presets, null, "fast")).toBe("fast");
    expect(pickAutoPreset(video("hevc", 1920, 1080), rules, presets, null, "fast")).toBe("remux");
  });
  it("revient aux réglages globaux si le préréglage n'existe plus ou n'est pas choisi", () => {
    expect(pickAutoPreset(video("h264", 1920, 1080), rules, presets, null, "supprimé")).toBeNull();
    expect(pickAutoPreset(video("h264", 1920, 1080), rules, presets, null, null)).toBeNull();
  });
  it("s'enregistre dans la liste des règles sans la perturber", () => {
    const raw = serializeAutoRules(rules, "fast");
    expect(sanitizeAutoFallback(raw)).toBe("fast");
    expect(sanitizeAutoRules(raw)).toEqual(rules);
    expect(sanitizeAutoFallback(serializeAutoRules(rules, null))).toBeNull();
    expect(serializeAutoRules(rules, null)).toHaveLength(1);
  });
});
