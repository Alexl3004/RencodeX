import { describe, expect, it, vi } from "vitest";
import tauriConf from "../../../../src-tauri/tauri.conf.json";
import { ReleasesStore } from "#lib/stores/app/releases.svelte";
import { ReleaseSheetStore, type DetailsFetcher } from "#lib/stores/app/releaseSheet.svelte";
import {
  ANILIST_URL, detailRows, detailsKey, detailsUrl, formatFacts, noEpisodeOverview, parseAnilistDetails, parseWorkerDetails, plainText, type ReleaseDetails,
} from "#lib/stores/app/releaseSheetModel";
import type { Release } from "#lib/stores/app/releasesModel";

const NOW = Date.parse("2026-12-29T10:00:00Z");
const release = (over: Partial<Release> = {}): Release => ({
  id: "series:1", source: "series", day: "2026-12-29", title: "Stick", detail: "Saison 2 · Épisode 10", platforms: ["Apple TV+"], pop: 10, ...over,
});
const worker = {
  overview: "Résumé", year: "2025", seasons: 2, minutes: 30, score: 7.4, genres: ["Comédie", "Action & Adventure"], by: ["Jason Keller"], cast: ["Owen Wilson"], status: "En cours",
  trailer: "abcdefghijk", banner: "https://image.tmdb.org/b.jpg", poster: "https://image.tmdb.org/p.jpg", episode: { name: "Fin", overview: "Le tour", still: null },
};
const details = parseWorkerDetails(worker)!;

describe("fiche : lecture", () => {
  it("n'appelle qu'une adresse autorisée par la CSP", () => {
    const connect = tauriConf.app.security.csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("connect-src"));
    expect(connect).toContain(ANILIST_URL);
    expect(connect).toContain(new URL(detailsUrl(release())).origin);
    expect(new URL(detailsUrl(release())).pathname).toBe("/title/series:1/2026-12-29");
  });

  it("lit la réponse du Worker et écarte les adresses inattendues", () => {
    expect(details).toMatchObject({ genres: ["Comédie", "Action et aventure"], trailer: "abcdefghijk", episode: { name: "Fin", still: null } });
    const odd = parseWorkerDetails({ ...worker, banner: "https://ailleurs.test/b.jpg", trailer: "x&y=1", cast: [1, "A"], episode: null });
    expect(odd).toMatchObject({ banner: null, trailer: null, cast: ["A"], episode: null });
    for (const bad of [null, "x", {}, { error: "absent du calendrier" }]) expect(parseWorkerDetails(bad)).toBeNull();
  });

  it("lit la réponse d'AniList", () => {
    const media = {
      description: "A &amp; B<br><br>\n<i>Suite</i> ~!le coupable!~", genres: ["Mystery"], averageScore: 81, seasonYear: null, startDate: { year: 1996 }, episodes: null, duration: 25,
      status: "RELEASING", title: { romaji: "Meitantei Conan" }, bannerImage: "https://s4.anilist.co/b.jpg", coverImage: { large: "https://s4.anilist.co/c.jpg" },
      trailer: { id: "abcdefghijk", site: "dailymotion" }, studios: { nodes: [{ name: "TMS" }] },
    };
    expect(parseAnilistDetails({ data: { Media: media } })).toMatchObject({
      overview: "A & B\n\nSuite", genres: ["Mystère"], score: 8.1, year: "1996", status: "En cours", original: "Meitantei Conan", trailer: null, by: ["TMS"], episode: null,
    });
    expect(parseAnilistDetails({ data: { Media: null } })).toBeNull();
    expect(plainText("a &inconnu; b")).toBe("a &inconnu; b");
  });

  it("met en forme les détails, sans ligne vide", () => {
    expect(formatFacts(details)).toBe("2025, 2 saisons, 30 min");
    expect(formatFacts({ ...details, year: "", seasons: 1, minutes: 100 })).toBe("1 saison, 1 h 40");
    expect(detailRows(release(), details).map((r) => `${r.label} : ${r.value}`)).toEqual([
      "Note : 7,4 sur 10", "Genres : Comédie, Action et aventure", "Création : Jason Keller", "Avec : Owen Wilson", "Statut : En cours",
    ]);
    expect(detailRows(release(), { ...details, original: "Stick", score: null }).map((r) => r.label)).not.toContain("Titre original");
    expect(noEpisodeOverview("Saison 2 · Épisode 10")).toBe("Pas de résumé pour cet épisode.");
    expect(noEpisodeOverview("Saison 1 · intégrale")).toBe("Pas de résumé pour cette saison.");
  });

  it("partage la fiche d'un anime entre ses épisodes, pas celle d'une série", () => {
    expect(detailsKey(release({ id: "anime:1", source: "anime" }))).toBe(detailsKey(release({ id: "anime:1", source: "anime", day: "2027-01-05" })));
    expect(detailsKey(release())).not.toBe(detailsKey(release({ day: "2027-01-05" })));
  });
});

describe("fiche : navigation", () => {
  const first = release({ pop: 30 });
  const second = release({ id: "series:2", title: "Deux", pop: 20 });
  const nextWeek = release({ day: "2027-01-05", detail: "Saison 2 · Épisode 11" });

  async function setup(fetcher: DetailsFetcher = async () => details) {
    const calendar = new ReleasesStore(async () => ({ updatedAt: NOW, entries: [second, nextWeek, first] }), null, () => NOW, async () => []);
    await calendar.refresh(true);
    const spy = vi.fn(fetcher);
    return { calendar, fetcher: spy, sheet: new ReleaseSheetStore(spy, async () => {}, calendar) };
  }
  const settle = () => new Promise((done) => setTimeout(done));

  it("suit l'ordre de la semaine et s'arrête aux bords", async () => {
    const { sheet } = await setup();
    sheet.open(first);
    expect([sheet.index, sheet.siblings.length]).toEqual([0, 2]);
    sheet.step(-1);
    expect(sheet.current).toEqual(first);
    sheet.step(1);
    expect(sheet.current).toEqual(second);
    sheet.step(1);
    expect(sheet.current).toEqual(second);
  });

  it("emmène le calendrier vers l'épisode choisi, sauf depuis une liste", async () => {
    const { sheet, calendar } = await setup();
    const week = calendar.week;
    sheet.open(first);
    expect(sheet.episodes.map((e) => e.day)).toEqual(["2026-12-29", "2027-01-05"]);
    sheet.showEpisode(nextWeek);
    expect(calendar.week).toBe(week + 1);
    expect([sheet.index, sheet.siblings.length]).toEqual([0, 1]);

    calendar.showList();
    sheet.open(second, [first, second]);
    sheet.step(-1);
    sheet.showEpisode(nextWeek);
    expect(calendar.view).toBe("list");
    expect(sheet.index).toBe(0);
  });

  it("ne lit une fiche qu'une fois, et pas celles qu'on ne fait que traverser", async () => {
    const { sheet, fetcher } = await setup();
    sheet.open(first);
    sheet.step(1);
    sheet.step(-1);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sheet.details).toEqual(details);
    sheet.close();
    sheet.open(first);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("signale un échec et permet de réessayer", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let answer: ReleaseDetails | null = null;
    const { sheet } = await setup(async () => answer);
    sheet.open(first);
    await settle();
    expect([sheet.failed, sheet.details]).toEqual([true, null]);
    answer = details;
    sheet.retry();
    await settle();
    expect([sheet.failed, sheet.details]).toEqual([false, details]);
  });
});
