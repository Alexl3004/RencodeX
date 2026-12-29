import { describe, it, expect } from "vitest";
import { chooseLabel, currentWork, filesLabel, workFacts, workKey, workLength, worksToChoose } from "../workChoice";
import type { AppFile, RemoteKindResult } from "#lib/stores/types";
import type { TmdbPreview } from "#lib/stores/files/remoteKind";

const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 31911, media_type: "tv", title: "Fullmetal Alchemist: Brotherhood", year: 2009, is_animation: true,
  original_language: "ja", origin_country: ["JP"], confidence: "exact", from_cache: false, fetched_at: null, stale: false, ...o,
});
const file = (path: string, title: string, o: Partial<AppFile> = {}): AppFile =>
  ({ path, filename: path, status: "ready", cleaned: { title, season_episode: "S01E01", year: "" }, ...o }) as AppFile;
const preview = (o: Partial<TmdbPreview> = {}): TmdbPreview =>
  ({ remote: remote(), original_title: "", overview: "", poster_url: null, seasons: null, episodes: null, ...o });

describe("worksToChoose", () => {
  it("pose une question par œuvre, pas par épisode", () => {
    const works = worksToChoose([file("a.mkv", "Monster"), file("b.mkv", "MONSTER"), file("c.mkv", "Naruto")]);
    expect(works.map((w) => [w.query, w.paths])).toEqual([["Monster", ["a.mkv", "b.mkv"]], ["Naruto", ["c.mkv"]]]);
  });
  it("distingue deux œuvres du même titre par l'année", () => {
    const year = (y: string) => ({ cleaned: { title: "Dune", season_episode: "", year: y } as never });
    expect(worksToChoose([file("a.mkv", "Dune", year("1984")), file("b.mkv", "Dune", year("2021"))]).map((w) => w.year)).toEqual([1984, 2021]);
  });
  it("sans titre lu : chaque fichier à part, avec son nom comme recherche", () => {
    const works = worksToChoose([file("Mon_Film.x.mkv", ""), file("Autre.mkv", "")]);
    expect(works.map((w) => [w.query, w.readable])).toEqual([["Mon Film x", false], ["Autre", false]]);
  });
  it("ne garde une fiche actuelle que si tous les fichiers la partagent", () => {
    const a = file("a.mkv", "Monster", { remote_kind: remote() });
    expect(worksToChoose([a, { ...a, path: "b.mkv" }])[0]!.current).toBe("tv:31911");
    expect(worksToChoose([a, file("b.mkv", "Monster")])[0]!.current).toBeNull();
  });
});

describe("fiche", () => {
  it("clé et fiche actuelle", () => {
    expect(workKey(remote())).toBe("tv:31911");
    expect(currentWork({ remote_kind: remote({ confidence: "ambiguous" }) })).toBeNull();
    expect(currentWork({ remote_kind: remote({ confidence: "close" }) })).toBe("tv:31911");
  });
  it("se décrit en une ligne", () => {
    expect(workFacts(preview())).toMatch(/^Animé, 2009, VO /);
    expect(workFacts(preview({ remote: remote({ media_type: "movie", is_animation: false, year: null, original_language: null }) }))).toBe("Film, date inconnue");
    expect(workFacts(preview({ remote: remote({ original_language: "en" }) }))).toMatch(/^Série d'animation, 2009/);
  });
  it("longueur et libellés", () => {
    expect(workLength(preview({ seasons: 1, episodes: 64 }))).toBe("1 saison, 64 épisodes");
    expect(workLength(preview())).toBe("");
    expect([filesLabel(1), filesLabel(3), chooseLabel(1), chooseLabel(3)]).toEqual(["ce fichier", "3 fichiers", "Choisir l'œuvre…", "Choisir l'œuvre… (3)"]);
  });
});
