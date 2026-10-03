import { describe, it, expect } from "vitest";
import {
  defaultAudioRules,
  detectAudioContentKind,
  pickDefaultAudioLang,
  sanitizeDefaultAudioRules,
} from "../defaultAudio";

const rules = defaultAudioRules();

describe("defaultAudioRules (valeurs d'usine)", () => {
  it("animé → jpn, série → eng, film → eng, repli fre > eng > jpn", () => {
    expect(rules.preferred).toEqual({ anime: "jpn", series: "eng", movie: "eng" });
    expect(rules.fallback).toEqual(["fre", "eng", "jpn"]);
  });

  it("désactivé par défaut (aucun changement des sorties existantes)", () => {
    expect(rules.enabled).toBe(false);
  });

  it("retourne un objet neuf à chaque appel (pas d'état partagé)", () => {
    const a = defaultAudioRules();
    a.preferred.anime = "fre";
    a.fallback.push("ger");
    expect(defaultAudioRules().preferred.anime).toBe("jpn");
    expect(defaultAudioRules().fallback).toEqual(["fre", "eng", "jpn"]);
  });
});

describe("pickDefaultAudioLang — les 4 scénarios demandés", () => {
  it("animé multi JAP + FR → JAP", () => {
    expect(pickDefaultAudioLang(["jpn", "fre"], "anime", rules)).toBe("jpn");
    expect(pickDefaultAudioLang(["fre", "jpn"], "anime", rules)).toBe("jpn");
  });

  it("série multi ENG + FR → ENG", () => {
    expect(pickDefaultAudioLang(["fre", "eng"], "series", rules)).toBe("eng");
  });

  it("film multi ENG + FR → ENG", () => {
    expect(pickDefaultAudioLang(["fre", "eng"], "movie", rules)).toBe("eng");
  });

  it("film VF FR → FR (préférée absente → repli)", () => {
    expect(pickDefaultAudioLang(["fre"], "movie", rules)).toBe("fre");
  });
});

describe("pickDefaultAudioLang — repli", () => {
  it("préférée absente → premier de l'ordre de repli présent", () => {
    expect(pickDefaultAudioLang(["ger", "jpn", "fre"], "movie", rules)).toBe("fre");
    expect(
      pickDefaultAudioLang(["ger", "jpn", "fre"], "movie", { ...rules, fallback: ["jpn", "fre"] }),
    ).toBe("jpn");
  });

  it("rien ne correspond → première piste", () => {
    expect(pickDefaultAudioLang(["ger", "spa"], "series", rules)).toBe("ger");
  });

  it("la préférée l'emporte sur le repli même si elle vient plus tard dans le fichier", () => {
    expect(pickDefaultAudioLang(["fre", "jpn"], "anime", rules)).toBe("jpn");
  });

  it("aucune piste → null", () => {
    expect(pickDefaultAudioLang([], "movie", rules)).toBeNull();
  });

  it("ignore la casse et les espaces", () => {
    expect(pickDefaultAudioLang([" ENG "], "movie", rules)).toBe("eng");
  });

  it("préférée vide + repli vide → première piste", () => {
    const r = { preferred: { movie: "", series: "", anime: "" }, fallback: [] };
    expect(pickDefaultAudioLang(["fre", "eng"], "movie", r)).toBe("fre");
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

  it("film d'animation japonais multi JAP + FR → animé (JAP par défaut)", () => {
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

  it("conserve une config valide", () => {
    const cfg = {
      enabled: true,
      preferred: { movie: "fre", series: "jpn", anime: "eng" },
      fallback: ["eng", "fre"],
    };
    expect(sanitizeDefaultAudioRules(cfg)).toEqual(cfg);
  });

  it("config partielle → complétée avec les valeurs d'usine", () => {
    const out = sanitizeDefaultAudioRules({ enabled: true, preferred: { anime: "fre" } });
    expect(out.enabled).toBe(true);
    expect(out.preferred).toEqual({ movie: "eng", series: "eng", anime: "fre" });
    expect(out.fallback).toEqual(["fre", "eng", "jpn"]);
  });

  it("rejette les types invalides champ par champ", () => {
    const out = sanitizeDefaultAudioRules({
      enabled: "yes",
      preferred: { movie: 3, series: "", anime: "  JPN " },
      fallback: ["fre", 7, "", null, "eng"],
    });
    expect(out.enabled).toBe(false);
    expect(out.preferred).toEqual({ movie: "eng", series: "eng", anime: "jpn" });
    expect(out.fallback).toEqual(["fre", "eng"]);
  });

  it("dédoublonne le repli (sans toucher à l'ordre)", () => {
    expect(sanitizeDefaultAudioRules({ fallback: ["fre", "eng", "fre", "jpn", "eng"] }).fallback).toEqual([
      "fre", "eng", "jpn",
    ]);
  });

  it("un repli explicitement vide est conservé", () => {
    expect(sanitizeDefaultAudioRules({ fallback: [] }).fallback).toEqual([]);
  });
});
