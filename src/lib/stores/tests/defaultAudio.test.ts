import { describe, it, expect } from "vitest";
import {
  cloneDefaultAudioRules,
  defaultAudioRules,
  detectAudioContentKind,
  isCommentaryOrAdTitle,
  pickDefaultAudio,
  sanitizeDefaultAudioRules,
  type AudioTrackInfo,
  type DefaultAudioRule,
  type DefaultAudioRules,
} from "../encoding/defaultAudio";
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
  it("animé → jpn, série → eng, film → eng, puis repli fre > eng > jpn", () => {
    expect(cfg.rules.map((r) => [r.when.kind ?? null, r.pick.lang])).toEqual([
      ["anime", "jpn"], ["series", "eng"], ["movie", "eng"],
      [null, "fre"], [null, "eng"], [null, "jpn"],
    ]);
    expect(cfg.ifNone).toBe("first");
  });

  it("désactivé par défaut (aucun changement des sorties existantes)", () => {
    expect(cfg.enabled).toBe(false);
  });

  it("retourne un objet neuf à chaque appel (pas d'état partagé)", () => {
    const a = defaultAudioRules();
    a.rules[0].pick.lang = "fre";
    a.rules.pop();
    expect(defaultAudioRules().rules[0].pick.lang).toBe("jpn");
    expect(defaultAudioRules().rules).toHaveLength(6);
  });
});

describe("pickDefaultAudio — les 4 scénarios historiques (règles d'usine)", () => {
  it("animé multi JAP + FR → JAP", () => {
    expect(pick("anime", tr("jpn", "fre")).index).toBe(0);
    expect(pick("anime", tr("fre", "jpn")).index).toBe(1);
  });
  it("série multi ENG + FR → ENG", () => {
    expect(pick("series", tr("fre", "eng")).index).toBe(1);
  });
  it("film multi ENG + FR → ENG", () => {
    expect(pick("movie", tr("fre", "eng")).index).toBe(1);
  });
  it("film VF FR → FR (règle ENG sans piste → règle suivante)", () => {
    expect(pick("movie", tr("fre")).index).toBe(0);
  });
});

describe("pickDefaultAudio — règles ordonnées", () => {
  it("la première règle qui correspond gagne", () => {
    const c = withRules([rule("fre"), rule("eng")]);
    expect(pick("movie", tr("eng", "fre"), [], c)).toEqual({ index: 1, ruleId: c.rules[0].id });
  });

  it("une règle dont la piste visée est absente laisse la main à la suivante", () => {
    const c = withRules([rule("jpn"), rule("eng")]);
    expect(pick("movie", tr("fre", "eng"), [], c).index).toBe(1);
  });

  it("une règle désactivée est ignorée", () => {
    const c = withRules([rule("fre", {}, { enabled: false }), rule("eng")]);
    expect(pick("movie", tr("fre", "eng"), [], c).index).toBe(1);
  });

  it("condition de type de contenu", () => {
    const c = withRules([rule("jpn", { kind: "anime" }), rule("fre")]);
    expect(pick("anime", tr("fre", "jpn"), [], c).index).toBe(1);
    expect(pick("series", tr("fre", "jpn"), [], c).index).toBe(0);
  });

  it("condition sur le nombre d'audios", () => {
    const c = withRules([rule("eng", { audioCount: "many" }), rule("fre")]);
    expect(pick("movie", tr("fre", "eng"), [], c).index).toBe(1);
    expect(pick("movie", tr("fre"), [], c).index).toBe(0);
  });

  it("audioInclude : au moins une des langues listées est présente", () => {
    const c = withRules([rule("fre", { audioInclude: ["jpn", "kor"] }), rule("eng")]);
    expect(pick("movie", tr("eng", "kor", "fre"), [], c).index).toBe(2);
    expect(pick("movie", tr("eng", "fre"), [], c).index).toBe(0);
  });

  it("conditions sur les sous-titres (présence / nombre)", () => {
    const c = withRules([
      rule("jpn", { subsInclude: ["fre"] }), // ST français → VO
      rule("fre", { subsCount: "none" }),    // aucun ST → VF
      rule("eng"),
    ]);
    const t = tr("fre", "eng", "jpn");
    expect(pick("movie", t, ["fre"], c).index).toBe(2);
    expect(pick("movie", t, [], c).index).toBe(0);
    expect(pick("movie", t, ["eng"], c).index).toBe(1);
  });

  it("les conditions sont cumulées (ET)", () => {
    const c = withRules([rule("jpn", { kind: "anime", subsInclude: ["fre"] }), rule("fre")]);
    const t = tr("fre", "jpn");
    expect(pick("anime", t, ["fre"], c).index).toBe(1);
    expect(pick("anime", t, [], c).index).toBe(0);
    expect(pick("movie", t, ["fre"], c).index).toBe(0);
  });

  it("la région de la piste visée départage VFQ / VFF", () => {
    const vfq: DefaultAudioRule = { id: "vfq", enabled: true, when: {}, pick: { lang: "fre", region: "CA" } };
    const c = withRules([vfq, rule("fre")]);
    const t: AudioTrackInfo[] = [{ lang: "fre", region: "FR" }, { lang: "fre", region: "CA" }];
    expect(pick("movie", t, [], c).index).toBe(1);
    expect(pick("movie", [{ lang: "fre", region: "FR" }, { lang: "fre" }], [], c).index).toBe(0);
  });

  it("langue et région : casse et espaces ignorés", () => {
    const c = withRules([rule(" ENG ")]);
    expect(pick("movie", [{ lang: "eng" }], [], c).index).toBe(0);
  });
});

describe("pickDefaultAudio — si aucune règle ne désigne de piste", () => {
  it("ifNone = first → première piste hors commentaire", () => {
    const c = withRules([rule("eng")], "first");
    const t: AudioTrackInfo[] = [{ lang: "ger", title: "Commentary" }, { lang: "spa" }];
    expect(pick("movie", t, [], c)).toEqual({ index: 1, ruleId: null });
  });

  it("ifNone = first, que des commentaires → première piste", () => {
    const t: AudioTrackInfo[] = [{ lang: "ger", title: "Commentary" }, { lang: "spa", title: "AD" }];
    expect(pick("movie", t, [], withRules([])).index).toBe(0);
  });

  it("ifNone = keep → rien à changer", () => {
    expect(pick("movie", tr("ger", "spa"), [], withRules([rule("eng")], "keep"))).toEqual({ index: null, ruleId: null });
  });

  it("aucune piste → null", () => {
    expect(pick("movie", [])).toEqual({ index: null, ruleId: null });
  });
});

describe("commentaires / audiodescription", () => {
  it("détection des titres", () => {
    for (const t of ["Commentary", "Commentaire du réalisateur", "Audio Description", "AD", "English (AD)"])
      expect(isCommentaryOrAdTitle(t), t).toBe(true);
    for (const t of ["", "English", "Français", "Download", "Canada VFQ"])
      expect(isCommentaryOrAdTitle(t), t).toBe(false);
  });

  it("une piste normale est préférée à un commentaire de la même langue", () => {
    const c = withRules([rule("eng")]);
    const t: AudioTrackInfo[] = [
      { lang: "eng", title: "Commentary" }, { lang: "eng", title: "AD" }, { lang: "eng", title: "Main" },
    ];
    expect(pick("movie", t, [], c).index).toBe(2);
  });

  it("le commentaire est utilisé s'il est la seule piste de la langue", () => {
    const c = withRules([rule("eng")]);
    expect(pick("movie", [{ lang: "fre" }, { lang: "eng", title: "Commentary" }], [], c).index).toBe(1);
  });
});

describe("detectAudioContentKind", () => {
  const se = { season_episode: "S01E01" };

  it("JAP en première piste → animé", () => {
    expect(detectAudioContentKind({ audio_langs: ["jpn", "fre"], cleaned: se })).toBe("anime");
  });
  it("FR listé avant JAP, sans ENG → animé", () => {
    expect(detectAudioContentKind({ audio_langs: ["fre", "jpn"], cleaned: se })).toBe("anime");
  });
  it("FR + JAP + ENG, JAP pas en premier → pas animé (série)", () => {
    expect(detectAudioContentKind({ audio_langs: ["fre", "eng", "jpn"], cleaned: se })).toBe("series");
  });
  it("ENG + FR avec saison/épisode → série", () => {
    expect(detectAudioContentKind({ audio_langs: ["fre", "eng"], cleaned: se })).toBe("series");
  });
  it("ENG + FR sans saison/épisode → film", () => {
    expect(detectAudioContentKind({ audio_langs: ["fre", "eng"], cleaned: { season_episode: "" } })).toBe("movie");
    expect(detectAudioContentKind({ audio_langs: ["fre", "eng"] })).toBe("movie");
  });
  it("film VF (FR seul) → film", () => {
    expect(detectAudioContentKind({ audio_langs: ["fre"] })).toBe("movie");
  });
  it("film d'animation japonais multi JAP + FR → animé", () => {
    expect(detectAudioContentKind({ audio_langs: ["jpn", "fre"] })).toBe("anime");
  });
  it("aucune piste audio → film", () => {
    expect(detectAudioContentKind({ audio_langs: [] })).toBe("movie");
  });
});

describe("sanitizeDefaultAudioRules", () => {
  it("valeur absente ou invalide → valeurs d'usine", () => {
    for (const v of [undefined, null, 42, "x", []]) {
      expect(sanitizeDefaultAudioRules(v)).toEqual(defaultAudioRules());
    }
  });

  it("conserve une config valide (aller-retour sans perte)", () => {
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
  });

  it("config partielle sans règles → règles d'usine", () => {
    const out = sanitizeDefaultAudioRules({ enabled: true });
    expect(out.enabled).toBe(true);
    expect(out.rules).toEqual(defaultAudioRules().rules);
    expect(out.ifNone).toBe("first");
  });

  it("règles invalides ignorées, valeurs nettoyées, ids dédoublonnés", () => {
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
  });

  it("une liste de règles explicitement vide est conservée", () => {
    expect(sanitizeDefaultAudioRules({ rules: [] }).rules).toEqual([]);
  });
});

describe("migration de l'ancien format (préférée par type + repli)", () => {
  it("produit des règles qui se comportent comme avant", () => {
    const out = sanitizeDefaultAudioRules({
      enabled: true,
      preferred: { movie: "fre", series: "jpn", anime: "eng" },
      fallback: ["eng", "fre"],
    });
    expect(out.enabled).toBe(true);
    expect(out.rules.map((r) => [r.when.kind ?? null, r.pick.lang])).toEqual([
      ["anime", "eng"], ["series", "jpn"], ["movie", "fre"], [null, "eng"], [null, "fre"],
    ]);
    expect(pick("anime", tr("fre", "eng"), [], out).index).toBe(1);
    expect(pick("movie", tr("fre", "eng"), [], out).index).toBe(0);
    // préférée absente → premier du repli présent
    expect(pick("series", tr("ger", "fre", "eng"), [], out).index).toBe(2);
  });

  it("valeurs invalides de l'ancien format : champ par champ, comme avant", () => {
    const out = sanitizeDefaultAudioRules({
      enabled: true,
      preferred: { movie: 3, series: "", anime: "  JPN " },
      fallback: ["fre", 7, "", null, "eng", "fre"],
    });
    expect(out.rules.map((r) => [r.when.kind ?? null, r.pick.lang])).toEqual([
      ["anime", "jpn"], ["series", "eng"], ["movie", "eng"], [null, "fre"], [null, "eng"],
    ]);
  });

  it("repli explicitement vide → seulement les règles par type", () => {
    const out = sanitizeDefaultAudioRules({ preferred: { movie: "eng", series: "eng", anime: "jpn" }, fallback: [] });
    expect(out.rules).toHaveLength(3);
  });
});

describe("cloneDefaultAudioRules", () => {
  it("copie profonde", () => {
    const a = defaultAudioRules();
    const b = cloneDefaultAudioRules(a);
    b.rules[0].pick.lang = "fre";
    b.rules[0].when.kind = "movie";
    expect(a.rules[0].pick.lang).toBe("jpn");
    expect(a.rules[0].when.kind).toBe("anime");
  });
});
