import { describe, it, expect } from "vitest";
import { defaultAutoRules, migrateLegacyProfiles, pickAutoPreset, sanitizeAutoRules, type AutoPresetRule } from "../encoding/autoPreset";
import type { StreamInfo } from "../types";

const presets = [{ id: "quality" }, { id: "remux" }, { id: "fast" }];
const hevc1080: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "hevc", language: "", width: 1920, height: 1080 },
];
const h264_1080: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "h264", language: "", width: 1920, height: 1080 },
];
const rule = (id: string, presetId: string, ...conditions: AutoPresetRule["conditions"]): AutoPresetRule =>
  ({ id, enabled: true, presetId, conditions });

describe("critère « Type de contenu » dans la liste unique", () => {
  const rules = [
    rule("a", "fast", { kind: "contentKind", value: "anime" }, { kind: "resolution", value: "1080p" }),
    rule("b", "remux", { kind: "codec", value: "hevc" }),
    rule("c", "quality", { kind: "contentKind", value: "movie" }),
  ];
  it("critère « Type de contenu » dans la liste unique", () => {
    // type ET source : la première règle qui correspond gagne
    {
      expect(pickAutoPreset(hevc1080, rules, presets, "anime")).toBe("fast");
      expect(pickAutoPreset(hevc1080, rules, presets, "movie")).toBe("remux");
      expect(pickAutoPreset(h264_1080, rules, presets, "movie")).toBe("quality");
    }
    // comparaison exacte : « Film » ne couvre pas « Film d'animation »
    {
      expect(pickAutoPreset(h264_1080, rules, presets, "animation_movie")).toBeNull();
    }
    // type inconnu : aucune condition « Type » ne correspond
    {
      expect(pickAutoPreset(h264_1080, rules, presets, null)).toBeNull();
    }
    // lecture du disque : un type inconnu est écarté, les règles « Type » de la v1 restent valides
    {
      const out = sanitizeAutoRules([
        { id: "x", presetId: "fast", conditions: [{ kind: "contentKind", value: "documentaire" }] },
        { id: "y", presetId: "fast", conditions: [{ kind: "contentKind", value: "anime" }] },
      ]);
      expect(out?.map((r) => r.id)).toEqual(["y"]);
    }
  });
});

describe("migration des anciens profils par type", () => {
  const source = defaultAutoRules(); // HEVC → remux, 1080p → quality
  const profiles = { movie: "quality", anime: "fast" };

  it("migration des anciens profils par type", () => {
    // mode « profils » : règles « Type » en tête, règles source gardées mais désactivées
    {
      const m = migrateLegacyProfiles({ rules: source, rulesEnabled: false, profiles, profilesEnabled: true, profilesFirst: true });
      expect(m.enabled).toBe(true);
      expect(m.rules.map((r) => [r.id, r.enabled])).toEqual([
        ["auto-type-movie", true], ["auto-type-anime", true], ["auto-type-animation_movie", true],
        ["auto-hevc-copy", false], ["auto-1080p-quality", false],
      ]);
      // Même résultat qu'avant : le profil du type, le repli animation → film compris.
      expect(pickAutoPreset(hevc1080, m.rules, presets, "anime")).toBe("fast");
      expect(pickAutoPreset(hevc1080, m.rules, presets, "animation_movie")).toBe("quality");
      expect(pickAutoPreset(hevc1080, m.rules, presets, "series")).toBeNull();
    }
    // mode « règles » : règles source inchangées, règles « Type » ajoutées désactivées à la fin
    {
      const m = migrateLegacyProfiles({ rules: source, rulesEnabled: true, profiles, profilesEnabled: false, profilesFirst: false });
      expect(m.enabled).toBe(true);
      expect(m.rules.slice(0, 2).map((r) => r.enabled)).toEqual([true, true]);
      expect(m.rules.slice(2).every((r) => !r.enabled && r.conditions[0].kind === "contentKind")).toBe(true);
      expect(pickAutoPreset(hevc1080, m.rules, presets, "anime")).toBe("remux");
    }
    // les deux modes actifs (ancienne config) : la priorité tranche
    {
      const m = migrateLegacyProfiles({ rules: source, rulesEnabled: true, profiles, profilesEnabled: true, profilesFirst: true });
      expect(pickAutoPreset(hevc1080, m.rules, presets, "anime")).toBe("fast");
    }
    // sans profil : liste inchangée ; mode « profils » vide = rien d'attribué
    {
      expect(migrateLegacyProfiles({ rules: source, rulesEnabled: true, profiles: {}, profilesEnabled: false, profilesFirst: true }))
        .toEqual({ rules: source, enabled: true });
      expect(migrateLegacyProfiles({ rules: source, rulesEnabled: false, profiles: {}, profilesEnabled: true, profilesFirst: true }).enabled)
        .toBe(false);
    }
  });
});
