import { describe, it, expect } from "vitest";
import contract from "../../../../shared/opensubtitles_result_contract.json";
import {
  DEFAULT_FILTERS, buildSearchRequest, compareResults, dedupeResults, filterResults, flagsOf, formatDownloads,
  formatRating, formatUploadDate, isQuotaMessage, parseSeasonEpisode, prepareResults, resetAtFromMessage,
  resultLanguages, sortResults, targetOf, type SubtitleSearchResult,
} from "../searchModel";
import type { AppFile } from "#lib/stores/types";

const base = contract.results.movie_minimal as unknown as SubtitleSearchResult;
const r = (o: Partial<SubtitleSearchResult>): SubtitleSearchResult => ({ ...base, from_trusted: false, hearing_impaired: false, hd: false, download_count: 0, ...o });

describe("tri par pertinence", () => {
  it("tri par pertinence", () => {
    // moviehash_match > from_trusted > download_count > upload_date > file_id
    {
      const list = [
        r({ file_id: 6, download_count: 10, upload_date: "2020-01-01T00:00:00Z" }),
        r({ file_id: 5, download_count: 10, upload_date: "2024-01-01T00:00:00Z" }),
        r({ file_id: 4, download_count: 99 }),
        r({ file_id: 3, from_trusted: true, download_count: 1 }),
        r({ file_id: 2, moviehash_match: true, download_count: 0 }),
      ];
      expect(sortResults(list).map((x) => x.file_id)).toEqual([2, 3, 4, 5, 6]);
    }
    // est stable et déterministe quand tous les critères sont égaux (file_id croissant)
    {
      const same = { download_count: 5, upload_date: "2024-01-01T00:00:00Z" };
      const list = [r({ file_id: 9, ...same }), r({ file_id: 3, ...same }), r({ file_id: 7, ...same })];
      expect(sortResults(list).map((x) => x.file_id)).toEqual([3, 7, 9]);
      expect(sortResults([...list].reverse()).map((x) => x.file_id)).toEqual([3, 7, 9]);
    }
    // ne modifie pas la liste d'entrée et tolère une date illisible
    {
      const list = [r({ file_id: 2, upload_date: "n/a" }), r({ file_id: 1, upload_date: "n/a" })];
      const copy = [...list];
      expect(sortResults(list).map((x) => x.file_id)).toEqual([1, 2]);
      expect(list).toEqual(copy);
      expect(compareResults(list[0], list[0])).toBe(0);
    }
  });
});

describe("filtres", () => {
  const list = [
    r({ file_id: 1, language: "fr" }),
    r({ file_id: 2, language: "en", hearing_impaired: true }),
    r({ file_id: 3, language: "fr", ai_translated: true }),
    r({ file_id: 4, language: "FR", machine_translated: true, hearing_impaired: true }),
  ];
  it("filtres", () => {
    // malentendants uniquement
    {
      expect(filterResults(list, { ...DEFAULT_FILTERS, hearingImpairedOnly: true }).map((x) => x.file_id)).toEqual([2, 4]);
    }
    // masque les traductions automatiques (IA et machine)
    {
      expect(filterResults(list, { ...DEFAULT_FILTERS, hideMachineTranslated: true }).map((x) => x.file_id)).toEqual([1, 2]);
    }
    // langue (insensible à la casse) ; « all » garde tout
    {
      expect(filterResults(list, { ...DEFAULT_FILTERS, language: "fr" }).map((x) => x.file_id)).toEqual([1, 3, 4]);
      expect(filterResults(list, DEFAULT_FILTERS)).toHaveLength(4);
    }
    // les filtres se combinent
    {
      expect(filterResults(list, { language: "fr", hearingImpairedOnly: true, hideMachineTranslated: true })).toEqual([]);
    }
  });
});

describe("dédoublonnage", () => {
  it("dédoublonnage", () => {
    // un seul résultat par file_id (le premier rencontré)
    {
      const out = dedupeResults([r({ file_id: 1, release: "a" }), r({ file_id: 2 }), r({ file_id: 1, release: "b" })]);
      expect(out.map((x) => [x.file_id, x.release])).toEqual([[1, "a"], [2, base.release]]);
    }
    // prepareResults enchaîne dédoublonnage, filtre et tri
    {
      const out = prepareResults([r({ file_id: 2 }), r({ file_id: 1, moviehash_match: true }), r({ file_id: 2 })], DEFAULT_FILTERS);
      expect(out.map((x) => x.file_id)).toEqual([1, 2]);
    }
  });
});

describe("langues disponibles", () => {
  it("ordre de préférence puis alphabétique, sans doublon", () => {
    expect(resultLanguages([r({ language: "de" }), r({ language: "en" }), r({ language: "fr" }), r({ language: "EN" })], ["fr", "en"])).toEqual(["fr", "en", "de"]);
  });
});

describe("indicateurs et formats", () => {
  it("indicateurs et formats", () => {
    // n'affiche que les indicateurs vrais, dans un ordre fixe
    {
      expect(flagsOf(r({}))).toEqual([]);
      expect(flagsOf(r({ hd: true, moviehash_match: true, ai_translated: true })).map((f) => f.key)).toEqual(["moviehash_match", "hd", "ai_translated"]);
    }
    // date lisible, nombre groupé, note
    {
      expect(formatUploadDate("2025-05-02T19:54:42Z")).toBe("2 mai 2025");
      expect(formatUploadDate("n/a")).toBe("n/a");
      expect(formatDownloads(1)).toBe("1\u00A0téléchargement");
      expect(formatDownloads(12345)).toBe("12\u00A0345\u00A0téléchargements");
      expect(formatRating(8.5, 3)).toBe("8,5\u00A0/\u00A010 · 3\u00A0votes");
      expect(formatRating(0, 0)).toBe("—");
    }
  });
});

describe("erreurs", () => {
  it("reconnaît le message de quota épuisé (406) et son heure de remise à zéro", () => {
    const m = "Quota de téléchargements OpenSubtitles épuisé (remise à zéro : 2026-11-06T00:00:00Z).";
    expect(isQuotaMessage(m)).toBe(true);
    expect(isQuotaMessage("Quota de téléchargements OpenSubtitles épuisé.")).toBe(true);
    expect(isQuotaMessage("OpenSubtitles est injoignable.")).toBe(false);
    expect(resetAtFromMessage(m)).toBe("2026-11-06T00:00:00Z");
    expect(resetAtFromMessage("Quota de téléchargements OpenSubtitles épuisé.")).toBeNull();
  });
});

describe("buildSearchRequest", () => {
  const file = (o: Partial<AppFile>): AppFile => ({ path: "C:\\v\\Film.2001.mkv", filename: "Film.2001.mkv", cleaned: { title: "Film", year: "2001", season_episode: "" }, ...o }) as unknown as AppFile;
  const remote = (o: object) => ({ provider: "tmdb", provider_id: 129, media_type: "movie", title: "Film", year: 2001, confidence: "exact", ...o }) as never;

  it("buildSearchRequest", () => {
    // film reconnu : tmdb_id + type movie + hash + langues
    {
      expect(buildSearchRequest(file({ remote_kind: remote({}) }), ["fr", "en"], "ABCDEF0123456789")).toEqual({
        languages: ["fr", "en"], tmdb_id: 129, type: "movie", year: 2001, filename: "Film.2001.mkv", moviehash: "abcdef0123456789",
      });
    }
    // série reconnue : parent_tmdb_id + saison + épisode
    {
      const f = file({ filename: "Show.S02E05.mkv", cleaned: { title: "Show", year: "", season_episode: "S02E05" } as never, remote_kind: remote({ media_type: "tv", provider_id: 141, year: 1982 }) });
      expect(buildSearchRequest(f, ["fr"])).toEqual({ languages: ["fr"], parent_tmdb_id: 141, season_number: 2, episode_number: 5, type: "episode", year: 1982, filename: "Show.S02E05.mkv" });
    }
    // verdict ambigu ou absent : nom de fichier + année seulement ; hash invalide ignoré
    {
      const req = buildSearchRequest(file({ remote_kind: remote({ confidence: "ambiguous" }) }), ["fr"], "zz");
      expect(req.tmdb_id).toBeUndefined();
      expect(req.moviehash).toBeUndefined();
      expect(req).toMatchObject({ type: "all", year: 2001, filename: "Film.2001.mkv" });
    }
    // série sans saison lisible : pas d'identifiants de série
    {
      const f = file({ cleaned: { title: "Show", year: "", season_episode: "E12" } as never, remote_kind: remote({ media_type: "tv" }) });
      expect(buildSearchRequest(f, []).parent_tmdb_id).toBeUndefined();
      expect(parseSeasonEpisode("E12")).toBeNull();
      expect(parseSeasonEpisode("S01E03-E04")).toEqual({ season: 1, episode: 3 });
      expect(targetOf(f)).toMatchObject({ work: { type: "tv", id: 129 }, season: null, episode: 12 });
    }
    // œuvre et épisode corrigés par l'utilisateur : ils remplacent ceux de la détection
    {
      const f = file({ remote_kind: remote({}) });
      const req = buildSearchRequest(f, ["fr"], null, { work: { type: "tv", id: 30981, title: "Monster" }, season: 1, episode: 12 });
      expect(req).toMatchObject({ parent_tmdb_id: 30981, season_number: 1, episode_number: 12, type: "episode" });
      expect(req.tmdb_id).toBeUndefined();
    }
    // œuvre inconnue mais épisode corrigé : le titre lu et le bon numéro remplacent le nom du fichier
    {
      const f = file({ cleaned: { title: "Monster", year: "", season_episode: "E12" } as never });
      expect(buildSearchRequest(f, ["fr"], null, { work: null, season: 1, episode: 12 })).toMatchObject({ filename: "Monster S01E12", type: "episode" });
    }
  });
});
