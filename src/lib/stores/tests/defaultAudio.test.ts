import { describe, it, expect } from "vitest";
import { defaultAudioRules, detectAudioContentKind, pickDefaultAudio, sanitizeDefaultAudioRules, type AudioTrackInfo, type DefaultAudioRule, type DefaultAudioRules } from "../encoding/defaultAudio";
import type { MediaKind } from "../types";

const cfg = defaultAudioRules();

const tr = (...langs: string[]): AudioTrackInfo[] => langs.map((lang) => ({ lang }));
const pick = (kind: MediaKind, tracks: AudioTrackInfo[], subs: string[] = [], c: Pick<DefaultAudioRules, "rules" | "ifNone"> = cfg) =>
  pickDefaultAudio(tracks, { kind, subs }, c);
const rule = (lang: string, when: DefaultAudioRule["when"] = {}, extra: Partial<DefaultAudioRule> = {}): DefaultAudioRule => ({
  id: `${lang}-${JSON.stringify(when)}`,
  enabled: true,
  when,
  pick: { lang },
  ...extra,
});
const withRules = (rules: DefaultAudioRule[], ifNone: "first" | "keep" = "first") => ({ rules, ifNone });

describe("defaultAudioRules (valeurs d'usine)", () => {
  it("defaultAudioRules (valeurs d'usine)", () => {
    // animé → jpn, série → eng, film → eng, puis repli fre > eng > jpn
    {
      expect(cfg.rules.map((r) => [r.when.kind ?? null, r.pick.lang])).toEqual([
        ["anime", "jpn"], ["series", "eng"], ["movie", "eng"],
        [null, "fre"], [null, "eng"], [null, "jpn"],
      ]);
      expect(cfg.ifNone).toBe("first");
    }
    // désactivé par défaut (aucun changement des sorties existantes)
    {
      expect(cfg.enabled).toBe(false);
    }
  });

});

describe("pickDefaultAudio — les 4 scénarios historiques (règles d'usine)", () => {
  it("pickDefaultAudio — les 4 scénarios historiques (règles d'usine)", () => {
    // animé multi JAP + FR → JAP
    {
      expect(pick("anime", tr("jpn", "fre")).index).toBe(0);
      expect(pick("anime", tr("fre", "jpn")).index).toBe(1);
    }
    // série multi ENG + FR → ENG
    {
      expect(pick("series", tr("fre", "eng")).index).toBe(1);
    }
    // film VF FR → FR (règle ENG sans piste → règle suivante)
    {
      expect(pick("movie", tr("fre")).index).toBe(0);
    }
  });
});

describe("pickDefaultAudio — règles ordonnées", () => {
  it("pickDefaultAudio — règles ordonnées", () => {
    // la première règle qui correspond gagne
    {
      const c = withRules([rule("fre"), rule("eng")]);
      expect(pick("movie", tr("eng", "fre"), [], c)).toEqual({ index: 1, ruleId: c.rules[0].id });
    }
    // une règle dont la piste visée est absente laisse la main à la suivante
    {
      const c = withRules([rule("jpn"), rule("eng")]);
      expect(pick("movie", tr("fre", "eng"), [], c).index).toBe(1);
    }
    // une règle désactivée est ignorée
    {
      const c = withRules([rule("fre", {}, { enabled: false }), rule("eng")]);
      expect(pick("movie", tr("fre", "eng"), [], c).index).toBe(1);
    }
    // les conditions sont cumulées (ET)
    {
      const c = withRules([rule("jpn", { kind: "anime", subsInclude: ["fre"] }), rule("fre")]);
      const t = tr("fre", "jpn");
      expect(pick("anime", t, ["fre"], c).index).toBe(1);
      expect(pick("anime", t, [], c).index).toBe(0);
      expect(pick("movie", t, ["fre"], c).index).toBe(0);
    }
  });

});

describe("pickDefaultAudio — si aucune règle ne désigne de piste", () => {
  it("pickDefaultAudio — si aucune règle ne désigne de piste", () => {
    // ifNone = first → première piste hors commentaire
    {
      const c = withRules([rule("eng")], "first");
      const t: AudioTrackInfo[] = [{ lang: "ger", title: "Commentary" }, { lang: "spa" }];
      expect(pick("movie", t, [], c)).toEqual({ index: 1, ruleId: null });
    }
    // ifNone = keep → rien à changer
    {
      expect(pick("movie", tr("ger", "spa"), [], withRules([rule("eng")], "keep"))).toEqual({ index: null, ruleId: null });
    }
    // aucune piste → null
    {
      expect(pick("movie", [])).toEqual({ index: null, ruleId: null });
    }
  });
});

describe("commentaires / audiodescription", () => {
  it("une piste normale est préférée à un commentaire de la même langue", () => {
    const c = withRules([rule("eng")]);
    const t: AudioTrackInfo[] = [
      { lang: "eng", title: "Commentary" }, { lang: "eng", title: "AD" }, { lang: "eng", title: "Main" },
    ];
    expect(pick("movie", t, [], c).index).toBe(2);
  });

});

describe("detectAudioContentKind", () => {
  const se = { season_episode: "S01E01" };

  it("detectAudioContentKind", () => {
    // JAP en première piste → animé
    {
      expect(detectAudioContentKind({ audio_langs: ["jpn", "fre"], cleaned: se })).toBe("anime");
    }
    // FR + JAP + ENG, JAP pas en premier → pas animé (série)
    {
      expect(detectAudioContentKind({ audio_langs: ["fre", "eng", "jpn"], cleaned: se })).toBe("series");
    }
    // ENG + FR sans saison/épisode → film
    {
      expect(detectAudioContentKind({ audio_langs: ["fre", "eng"], cleaned: { season_episode: "" } })).toBe("movie");
      expect(detectAudioContentKind({ audio_langs: ["fre", "eng"] })).toBe("movie");
    }
  });
});

describe("sanitizeDefaultAudioRules", () => {
  it("sanitizeDefaultAudioRules", () => {
    // valeur absente ou invalide → valeurs d'usine
    {
      for (const v of [undefined, null, 42, "x", []]) {
        expect(sanitizeDefaultAudioRules(v)).toEqual(defaultAudioRules());
      }
    }
    // conserve une config valide (aller-retour sans perte)
    {
      const c: DefaultAudioRules = {
        enabled: true,
        ifNone: "keep",
        rules: [
          { id: "a", enabled: true, when: { kind: "anime", subsInclude: ["fre"], audioCount: "many" }, pick: { lang: "jpn" } },
          { id: "b", enabled: false, when: { subsCount: "none", audioInclude: ["eng", "kor"] }, pick: { lang: "fre", region: "CA" } },
        ],
      };
      expect(sanitizeDefaultAudioRules(c)).toEqual(c);
      expect(sanitizeDefaultAudioRules(JSON.parse(JSON.stringify(c)))).toEqual(c);
    }
    // règles invalides ignorées, valeurs nettoyées, ids dédoublonnés
    {
      const out = sanitizeDefaultAudioRules({
        enabled: "yes",
        ifNone: "n'importe quoi",
        rules: [
          null, 3, { pick: {} }, { pick: { lang: "français" } },
          { id: "x", pick: { lang: " JPN ", region: "ca" }, when: { kind: "podcast", audioCount: "few", subsInclude: ["FRE", "xx", 7] } },
          { id: "x", enabled: false, pick: { lang: "eng", region: "canada" } },
        ],
      });
      expect(out.enabled).toBe(false);
      expect(out.ifNone).toBe("first");
      expect(out.rules).toHaveLength(2);
      expect(out.rules[0]).toEqual({ id: "x", enabled: true, when: { subsInclude: ["fre"] }, pick: { lang: "jpn", region: "CA" } });
      expect(out.rules[1].id).not.toBe("x");
      expect(out.rules[1]).toMatchObject({ enabled: false, pick: { lang: "eng" } });
      expect(out.rules[1].pick.region).toBeUndefined();
    }
  });

});


