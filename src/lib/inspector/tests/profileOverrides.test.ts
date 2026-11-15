import { describe, it, expect } from "vitest";
import {
  AUTO_OVERRIDES, overridesFromProfileKey, profileKeyFromOverrides, profileSelectOptions,
} from "#lib/inspector/profileOverrides";
import { PROFILE_KEYS, PROFILE_LABELS, detectProfileKey, type ProfileKey } from "#lib/stores/encoding/contentProfiles";
import type { KindInput } from "#lib/stores/files/mediaKind";

const EXPECTED: Record<ProfileKey, { content_kind_override: string; animation_override: boolean | null }> = {
  movie:            { content_kind_override: "movie",  animation_override: false },
  series:           { content_kind_override: "series", animation_override: false },
  anime:            { content_kind_override: "anime",  animation_override: null },
  animation_movie:  { content_kind_override: "movie",  animation_override: true },
  animation_series: { content_kind_override: "series", animation_override: true },
};

// Fichiers « hostiles » : leurs indices automatiques contredisent le profil choisi.
const BASES: Record<string, KindInput> = {
  neutre: { audio_langs: ["eng"], filename: "Mon Fichier.mkv", path: "C:\\v\\Mon Fichier.mkv" },
  animeAuto: {
    audio_langs: ["jpn"], filename: "[Fansub] Show - 12.mkv", path: "C:\\Animation\\Show\\[Fansub] Show - 12.mkv",
    cleaned: { season_episode: "E12" }, duration_secs: 24 * 60,
  },
  animationAuto: {
    audio_langs: ["eng"], filename: "Cartoon Pixar 2019.mkv", path: "C:\\Films d'animation\\Cartoon Pixar 2019.mkv",
    duration_secs: 95 * 60,
  },
  serieLive: {
    audio_langs: ["eng"], filename: "Show.S01E02.mkv", path: "C:\\Series\\Show.S01E02.mkv",
    cleaned: { season_episode: "S01E02" }, duration_secs: 50 * 60,
  },
};

describe("ProfileKey → overrides (5 clés)", () => {
  it("ProfileKey → overrides (5 clés)", () => {
    for (const key of PROFILE_KEYS) {
      {
        expect(overridesFromProfileKey(key)).toEqual(EXPECTED[key]);
      }
    }
    // renvoie une copie (pas d'effet de bord sur la table interne)
    {
      const o = overridesFromProfileKey("movie");
      o.animation_override = true;
      expect(overridesFromProfileKey("movie").animation_override).toBe(false);
    }
  });
});

describe("overrides → ProfileKey (5 clés)", () => {
  it("overrides → ProfileKey (5 clés)", () => {
    for (const key of PROFILE_KEYS) {
      {
        expect(profileKeyFromOverrides(EXPECTED[key] as never)).toBe(key);
      }
    }
  });
});

describe("aller-retour", () => {
  it("aller-retour", () => {
    for (const key of PROFILE_KEYS) {
      {
        expect(profileKeyFromOverrides(overridesFromProfileKey(key))).toBe(key);
      }
    }
  });
});

describe("contrat avec detectProfileKey, quels que soient les indices automatiques", () => {
  it("contrat avec detectProfileKey, quels que soient les indices automatiques", () => {
    for (const key of PROFILE_KEYS) {
      for (const [name, base] of Object.entries(BASES)) {
        {
          const file: KindInput = { ...base, ...overridesFromProfileKey(key) };
          expect(detectProfileKey(file)).toBe(key);
        }
      }
    }
  });
});

describe("overrides indéterminés → null (la détection automatique décide)", () => {
  it("overrides indéterminés → null (la détection automatique décide)", () => {
    // automatique
    {
      expect(profileKeyFromOverrides(AUTO_OVERRIDES)).toBeNull();
      expect(profileKeyFromOverrides({})).toBeNull();
    }
    // type seul (film/série) sans animation forcée
    {
      expect(profileKeyFromOverrides({ content_kind_override: "movie", animation_override: null })).toBeNull();
      expect(profileKeyFromOverrides({ content_kind_override: "series" })).toBeNull();
    }
    // animation seule sans type
    {
      expect(profileKeyFromOverrides({ content_kind_override: null, animation_override: true })).toBeNull();
      expect(profileKeyFromOverrides({ animation_override: false })).toBeNull();
    }
    // animé : l'animation forcée n'y change rien
    {
      expect(profileKeyFromOverrides({ content_kind_override: "anime", animation_override: true })).toBe("anime");
      expect(profileKeyFromOverrides({ content_kind_override: "anime", animation_override: false })).toBe("anime");
    }
  });
});

describe("options du sélecteur", () => {
  it("options du sélecteur", () => {
    // 5 entrées, libellés de PROFILE_LABELS, ordre de PROFILE_KEYS
    {
      const opts = profileSelectOptions();
      expect(opts.map((o) => o.value)).toEqual([...PROFILE_KEYS]);
      for (const o of opts) expect(o.label).toBe(PROFILE_LABELS[o.value]);
    }
    // AUTO_OVERRIDES figé
    {
      expect(Object.isFrozen(AUTO_OVERRIDES)).toBe(true);
      expect(AUTO_OVERRIDES).toEqual({ content_kind_override: null, animation_override: null });
    }
  });
});
