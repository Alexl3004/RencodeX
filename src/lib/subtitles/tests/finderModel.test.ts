import { describe, it, expect } from "vitest";
import type { AppFile } from "#lib/stores/types";
import type { SearchTarget, SubtitleSearchResult } from "../searchModel";
import {
  affordable, applySpread, autoPick, costText, foundWork, fpsText, hasLanguage, matchLabel, matchOf, parseNumber, shortRelease, spreadLabel, spreadOf,
} from "../finderModel";

const r = (o: Partial<SubtitleSearchResult> = {}): SubtitleSearchResult => ({
  file_id: 1, subtitle_id: "1", language: "fr", release: "Monster.S01E12.1080p.BluRay", file_name: "m.srt", format: "srt", fps: 23.976,
  hearing_impaired: false, foreign_parts_only: false, ai_translated: false, machine_translated: false, from_trusted: false, hd: false,
  download_count: 10, votes: 0, ratings: 0, upload_date: "2025-01-01", moviehash_match: false, feature_type: "Episode", year: 2004, title: "Monster",
  imdb_id: null, tmdb_id: 900, season_number: 1, episode_number: 12, parent_imdb_id: null, parent_tmdb_id: 30981, uploader_name: null, url: null, ...o,
});
const MONSTER = { type: "tv", id: 30981, title: "Monster" } as const;
const ep = (episode: number | null, season: number | null = 1): SearchTarget => ({ work: MONSTER, season, episode });
const unknown: SearchTarget = { work: null, season: null, episode: 12 };

describe("correspondance", () => {
  it("n'annonce le bon épisode que si la recherche portait dessus", () => {
    expect(matchOf(r(), ep(12))).toBe("work");
    expect(matchLabel("work", ep(12))).toBe("Bon épisode");
    expect(matchOf(r(), unknown)).toBe("check");
    expect(matchOf(r(), ep(12, null))).toBe("check");
  });
  it("signale une œuvre ou un épisode différent, même renvoyé par une recherche précise", () => {
    expect(matchOf(r({ episode_number: 13 }), ep(12))).toBe("check");
    expect(matchOf(r({ parent_tmdb_id: 5 }), ep(12))).toBe("check");
    expect(matchOf(r({ parent_tmdb_id: null, season_number: null, episode_number: null }), ep(12))).toBe("work");
  });
  it("l'empreinte identique suffit", () => {
    expect(matchOf(r({ moviehash_match: true }), unknown)).toBe("file");
  });
  it("nomme l'œuvre trouvée", () => {
    expect(foundWork(r({ title: "Monster High" }))).toBe("Monster High, S01E12");
    expect(foundWork(r({ season_number: null, episode_number: null, year: 2003 }))).toBe("Monster (2003)");
    expect(foundWork(r({ title: null, season_number: null }))).toBe("");
  });
  it("raccourcit le nom de la version", () => {
    expect(shortRelease(r())).toBe("1080p.BluRay");
    expect(shortRelease(r({ release: "Monster.S01E12" }))).toBe("Monster.S01E12");
    expect(shortRelease(r({ release: "" }))).toBe("m.srt");
  });
});

describe("cadence", () => {
  it("signale 25 i/s sur une vidéo à 24, pas 23,976 contre 24", () => {
    expect(fpsText(25, 23.976)).toBe("25 fps, la vidéo est à 23,976 fps : décalage probable");
    expect(fpsText(24, 23.976)).toBe("24 fps, compatible avec la vidéo");
    expect(fpsText(0, 24)).toBe("Non indiquée");
  });
});

describe("autoPick", () => {
  const pick = (list: SubtitleSearchResult[], t = ep(12), langs = ["fr"], hi = false) => autoPick(list, t, 23.976, langs, hi)?.file_id ?? null;
  it("prend le premier résultat sûr", () => {
    expect(pick([r({ file_id: 1, fps: 25 }), r({ file_id: 2, hearing_impaired: true }), r({ file_id: 3, foreign_parts_only: true }), r({ file_id: 4, ai_translated: true }), r({ file_id: 5 })])).toBe(5);
  });
  it("ne choisit jamais un résultat à vérifier", () => {
    expect(pick([r()], unknown)).toBeNull();
  });
  it("accepte une cadence différente si l'empreinte est identique, et les malentendants à la demande", () => {
    expect(pick([r({ fps: 25, moviehash_match: true })])).toBe(1);
    expect(pick([r({ hearing_impaired: true })], ep(12), ["fr"], true)).toBe(1);
  });
  it("suit l'ordre des langues", () => {
    expect(pick([r({ file_id: 1, language: "en" }), r({ file_id: 2 })], ep(12), ["fr", "en"])).toBe(2);
    expect(pick([r({ file_id: 1, language: "en" })], ep(12), ["fr", "en"])).toBe(1);
  });
});

describe("hasLanguage", () => {
  const f = (o: object) => ({ streams: [], external_subs: [], ...o }) as unknown as AppFile;
  const sub = (language: string, title = "") => ({ index: 2, codec_type: "subtitle", codec_name: "ass", language, title });
  it("compte les pistes intégrées et externes, pas les forcées ni l'audio", () => {
    expect(hasLanguage(f({ streams: [sub("fre")] }), "fr")).toBe(true);
    expect(hasLanguage(f({ streams: [sub("fra")] }), "fr")).toBe(true);
    expect(hasLanguage(f({ external_subs: [{ path: "a", language: "eng", codec: "subrip" }] }), "en")).toBe(true);
    expect(hasLanguage(f({ streams: [sub("fre", "Français (forcé)")] }), "fr")).toBe(false);
    expect(hasLanguage(f({ streams: [{ ...sub("fre"), codec_type: "audio" }] }), "fr")).toBe(false);
  });
});

describe("correction étendue aux autres fichiers", () => {
  it("propose la même saison", () => {
    const s = spreadOf(ep(1), ep(1, 2), [ep(2), ep(3)]);
    expect(s).toEqual({ season: 2 });
    expect(spreadLabel(s!, 3)).toBe("Saison 2 pour les 3 fichiers");
    expect(applySpread(ep(2), s!)).toEqual(ep(2, 2));
    expect(spreadOf(ep(1), ep(1, 2), [ep(2, 2)])).toBeNull();
  });
  it("propose le même décalage d'épisodes, sauf s'il donnerait un épisode 0", () => {
    const s = spreadOf(ep(1), ep(13), [ep(2), ep(3)]);
    expect(s).toEqual({ shift: 12 });
    expect(spreadLabel(s!, 3)).toBe("Décaler aussi les 2 autres");
    expect(applySpread(ep(2), s!)).toEqual(ep(14));
    expect(spreadOf(ep(13), ep(1), [ep(5)])).toBeNull();
    expect(spreadOf(ep(1), ep(13), [])).toBeNull();
  });
  it("lit un nombre", () => {
    expect(parseNumber(" 12 ", 1)).toBe(12);
    expect(parseNumber("", 1)).toBeNull();
    expect(parseNumber("0", 1)).toBeUndefined();
    expect(parseNumber("0", 0)).toBe(0);
    expect(parseNumber("1a", 0)).toBeUndefined();
  });
});

describe("coût", () => {
  it("sert les premiers fichiers, les sous-titres déjà récupérés restant gratuits", () => {
    const picks = [{ n: 1, cached: false }, { n: 2, cached: false }, { n: 3, cached: true }];
    expect(affordable(picks, 1).map((p) => p.n)).toEqual([1, 3]);
    expect(affordable(picks, null)).toHaveLength(3);
  });
  it("dit ce que la validation consomme", () => {
    expect(costText(10, 10, 18, 1).text).toBe("10 téléchargements sur 18 restants aujourd'hui. 1 fichier sans choix.");
    expect(costText(10, 10, 6, 1)).toEqual({ text: "Quota : 6 téléchargements restants pour 10 choix.", short: true });
    expect(costText(0, 1, 0, 0).text).toBe("Déjà récupéré, sans quota.");
    expect(costText(1, 1, null, 0).text).toContain("inconnu");
    expect(costText(0, 0, 18, 3).text).toBe("Rien n'est téléchargé avant votre validation.");
  });
});
