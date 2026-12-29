import { afterEach, describe, expect, it, vi } from "vitest";
import { animeReleases, fetchAnime, type Airing } from "#lib/stores/app/animeReleases";
import { calendarWeeks } from "#lib/stores/app/releasesModel";

const DAYS = calendarWeeks("2026-12-29").flat();
const airing = (over: Partial<Airing> = {}, media: Partial<Airing["media"]> = {}): Airing => ({
  airingAt: Date.parse("2026-12-29T14:00:00Z") / 1000, episode: 3, ...over,
  media: {
    id: 7, title: { romaji: "Romaji", english: "English" }, coverImage: { medium: "https://s4.anilist.co/a.jpg" }, popularity: 9000, isAdult: false, episodes: 12,
    externalLinks: [{ site: "Crunchyroll", type: "STREAMING" }, { site: "Netflix", type: "SOCIAL" }], ...media,
  },
});

afterEach(() => vi.unstubAllGlobals());

describe("animes d'AniList", () => {
  it("donne une sortie complète, au jour de Paris", () => {
    expect(animeReleases([airing({ airingAt: Date.parse("2026-12-29T23:30:00Z") / 1000 })], DAYS)).toEqual([{
      id: "anime:7", source: "anime", day: "2026-12-30", ts: Date.parse("2026-12-29T23:30:00Z") / 1000, title: "English", detail: "Épisode 3",
      platforms: ["Crunchyroll"], pop: 9000, poster: "https://s4.anilist.co/a.jpg",
    }]);
    expect(animeReleases([airing({}, { title: { romaji: "Romaji", english: null } })], DAYS)[0]!.title).toBe("Romaji");
  });

  it("écarte adultes, confidentiels, hors calendrier et sans plateforme française", () => {
    expect(animeReleases([
      airing({}, { isAdult: true }), airing({}, { popularity: 10 }), airing({ airingAt: Date.parse("2027-03-04T10:00:00Z") / 1000 }),
      airing({}, { externalLinks: [{ site: "YouTube", type: "STREAMING" }] }), airing({}, { externalLinks: null }),
    ], DAYS)).toEqual([]);
  });

  it("réunit les épisodes du même jour et repère débuts et fins", () => {
    const of = (episodes: number[], total: number | null) => {
      const [r] = animeReleases(episodes.map((episode) => airing({ episode }, { episodes: total })), DAYS);
      return [r!.detail, r!.mark];
    };
    expect(of([5, 3, 4], 12)).toEqual(["Épisodes 3-5", undefined]);
    expect(of([1], null)).toEqual(["Épisode 1", "start"]);
    expect(of([12], 12)).toEqual(["Épisode 12", "end"]);
    expect(of([12], null)).toEqual(["Épisode 12", undefined]);
    expect(of([1, 2], 2)).toEqual(["Épisodes 1-2", "all"]);
    expect(of([1], 1)).toEqual(["Épisode 1", undefined]);
  });

  it("lit les pages une à une, puis s'arrête au premier refus", async () => {
    const pages: number[] = [];
    const reply = (page: number) => ({ data: { Page: { pageInfo: { hasNextPage: page < 3 }, airingSchedules: [airing({}, { id: page })] } } });
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const { page } = (JSON.parse(init.body as string) as { variables: { page: number } }).variables;
      pages.push(page);
      return new Response(JSON.stringify(reply(page)));
    });
    expect((await fetchAnime(DAYS)).map((r) => r.id)).toEqual(["anime:1", "anime:2", "anime:3"]);
    expect(pages).toEqual([1, 2, 3]);

    const refuse = vi.fn(async () => new Response("{}", { status: 403 }));
    vi.stubGlobal("fetch", refuse);
    await expect(fetchAnime(DAYS)).rejects.toThrow("403");
    expect(refuse).toHaveBeenCalledTimes(1);
  });
});
