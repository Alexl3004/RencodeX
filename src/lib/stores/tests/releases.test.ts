import { describe, expect, it, vi } from "vitest";
import tauriConf from "../../../../src-tauri/tauri.conf.json";
import { ANIME_MAX_AGE_MS, FOLLOWED_STORAGE_KEY, HIDDEN_STORAGE_KEY, RELEASES_MAX_AGE_MS, RELEASES_RETRY_MS, RELEASES_STORAGE_KEY, ReleasesStore } from "#lib/stores/app/releases.svelte";
import {
  CURRENT_WEEK, RELEASES_URL, calendarWeeks, countLabel, dayKey, dayTint, formatColumn, formatDay, formatUpdated, formatWhen, groupByDay, groupFollowed,
  fullDetail, markSentence, matchesFilter, parseFollowed, parseHidden, parseReleases, searchTitles, toFollowed, VOD,
  platformCounts, releaseUrl, shortDetail, type Release,
} from "#lib/stores/app/releasesModel";

const NOW = Date.parse("2026-12-29T10:00:00Z");
const POSTER = "https://image.tmdb.org/t/p/w92/a.jpg";
const release = (over: Partial<Release> = {}): Release => ({
  id: "series:1", source: "series", day: "2026-12-29", title: "Titre", detail: "Saison 6 · Épisode 6", platforms: ["Netflix"], pop: 10, ...over,
});

function memStorage(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("recherche", () => {
  const entries = [
    release({ id: "anime:1", source: "anime", title: "Detective Conan", day: "2027-01-02" }),
    release({ id: "anime:1", source: "anime", title: "Detective Conan", day: "2027-01-09" }),
    release({ id: "series:2", title: "Tulsa King" }),
    release({ id: "anime:3", source: "anime", title: "#I'm Looking For a Zombie" }),
    release({ id: "series:4", title: "Le Cœur a ses raisons" }),
    release({ id: "series:5", title: "Sorcières de Mayfair" }),
  ];
  const ids = (query: string) => searchTitles(entries, query).map((t) => t.id);

  it("ignore accents, majuscules et ordre des mots, et donne une ligne par titre", () => {
    expect(ids("conan DÉT")).toEqual(["anime:1"]);
    expect(ids("sorcieres")).toEqual(["series:5"]);
    expect(ids("coeur")).toEqual(["series:4"]);
    expect(ids("cœur")).toEqual(["series:4"]);
  });

  it("ne cherche qu'au début des mots", () => {
    expect(ids("king")).toEqual(["series:2"]);
    expect(ids("conan king")).toEqual([]);
  });

  it("ne trouve rien sans lettre ni chiffre", () => {
    for (const q of ["", "  ", "#'"]) expect(ids(q)).toEqual([]);
  });
});

describe("lecture de la liste", () => {
  it("écarte les sorties illisibles, les doublons et les affiches d'un autre serveur", () => {
    const list = parseReleases({
      updatedAt: 5,
      entries: [
        release({ poster: POSTER }), release(), release({ id: "movies:2", poster: "https://ailleurs.test/x.jpg" }),
        { ...release(), id: "series:1/../x" }, { ...release(), id: "series:3", day: "demain" }, { ...release(), id: "series:4", title: " " }, null,
      ],
    })!;
    expect(list.updatedAt).toBe(5);
    expect(list.entries.map((e) => [e.id, e.source, e.poster])).toEqual([["series:1", "series", POSTER], ["movies:2", "movies", undefined]]);
    for (const bad of [null, "x", {}, { entries: "x" }]) expect(parseReleases(bad)).toBeNull();
  });

  it("n'appelle que des adresses autorisées par la CSP de l'application compilée", () => {
    const csp = tauriConf.app.security.csp.split(";").map((d) => d.trim());
    expect(csp.find((d) => d.startsWith("connect-src"))).toContain(new URL(RELEASES_URL).origin);
    for (const host of ["https://image.tmdb.org", "https://s4.anilist.co"]) expect(csp.find((d) => d.startsWith("img-src"))).toContain(host);
  });
});

describe("jours et libellés", () => {
  it("couvre cinq semaines du lundi au dimanche, à l'heure de Paris", () => {
    expect(dayKey(Date.parse("2026-12-28T23:05:00Z"))).toBe("2026-12-29");
    const weeks = calendarWeeks("2027-01-03");
    expect(weeks).toHaveLength(5);
    expect([weeks[0]![0], weeks[CURRENT_WEEK]![0], weeks[4]![6]]).toEqual(["2026-12-14", "2026-12-28", "2027-01-17"]);
  });

  it("écrit les dates et les nombres comme en français", () => {
    expect([formatDay("2027-01-01"), formatDay("2026-12-31"), formatColumn("2026-12-28")]).toEqual(["1er janvier", "31 décembre", "lun 28"]);
    expect([0, 1, 2].map(countLabel)).toEqual(["Aucune sortie", "1 sortie", "2 sorties"]);
    expect(formatUpdated(Date.parse("2026-12-29T00:20:00Z"), NOW)).toBe("aujourd'hui à 01:20");
    expect(formatUpdated(Date.parse("2026-12-28T10:20:00Z"), NOW)).toBe("le 28 décembre à 11:20");
  });

  it("abrège le détail sans le perdre", () => {
    expect(shortDetail(release())).toBe("S6 É6");
    expect(shortDetail(release({ detail: "Saison 2 · Épisodes 1-3" }))).toBe("S2 É1-3");
    expect(shortDetail(release({ detail: "Saison 1 · intégrale" }))).toBe("S1 intégrale");
    expect(shortDetail(release({ source: "anime", detail: "Épisode 12", ts: Date.parse("2026-12-29T14:00:00Z") / 1000 }))).toBe("É12 à 15:00");
    expect(shortDetail(release({ source: "movies", detail: "Film" }))).toBe("Film");
    expect(shortDetail(release({ source: "movies", platforms: [] }))).toBe("Film en VOD");
  });

  it("mène à la bonne page", () => {
    expect(releaseUrl({ id: "anime:7" })).toBe("https://anilist.co/anime/7");
    expect(releaseUrl({ id: "series:7" })).toContain("themoviedb.org/tv/7");
    expect(releaseUrl({ id: "movies:7" })).toContain("themoviedb.org/movie/7");
  });
});

describe("regroupements", () => {
  it("range un jour par heure, puis par popularité", () => {
    const list = [release({ id: "series:1", pop: 1 }), release({ id: "series:2", pop: 9 }), release({ id: "anime:2", ts: 20 }), release({ id: "anime:1", ts: 10 })];
    expect(groupByDay(list).get("2026-12-29")!.map((r) => r.id)).toEqual(["anime:1", "anime:2", "series:2", "series:1"]);
  });

  it("compte les plateformes selon le type choisi et garde celle qui est filtrée", () => {
    const list = [release({ platforms: ["Netflix", "Canal+"] }), release({ id: "series:2" }), release({ id: "movies:3", source: "movies", platforms: ["Disney+"] })];
    expect(platformCounts(list, { source: "all", platform: null })).toEqual([{ name: "Netflix", count: 2 }, { name: "Canal+", count: 1 }, { name: "Disney+", count: 1 }]);
    expect(platformCounts(list, { source: "movies", platform: "Netflix" })).toEqual([{ name: "Disney+", count: 1 }, { name: "Netflix", count: 0 }]);
  });

  it("teinte les jours sans jamais dépasser la limite lisible", () => {
    expect([dayTint(0, 10), dayTint(10, 10), dayTint(0, 0)]).toEqual([0, 36, 0]);
    expect(dayTint(1, 10)).toBeGreaterThanOrEqual(8);
  });
});

describe("débuts et fins de saison", () => {
  it("le dit à côté de l'épisode et dans la fiche", () => {
    const end = release({ mark: "end" });
    expect(fullDetail(end)).toBe("Saison 6 · Épisode 6, fin de saison");
    expect(fullDetail(release({ mark: "start" }))).toContain(", début de saison");
    expect(fullDetail(release({ mark: "all", detail: "Saison 1 · intégrale" }))).toBe("Saison 1 · intégrale");
    expect(markSentence(end, "2026-12-28")).toBe("Fin de la saison 6 : elle sera complète ce jour-là.");
    expect(markSentence(end, end.day)).toBe("Fin de la saison 6 : elle est complète.");
    expect(markSentence({ ...end, detail: "Épisode 12" }, end.day)).toBe("Dernier épisode : la saison est complète.");
    expect(markSentence(release(), end.day)).toBe("");
  });

  it("se combine aux autres filtres et ignore un repère inconnu", () => {
    const end = release({ mark: "end" });
    expect(matchesFilter(end, { source: "series", platform: "Netflix", mark: "end" })).toBe(true);
    expect(matchesFilter(end, { source: "anime", platform: null, mark: "end" })).toBe(false);
    expect(matchesFilter(release(), { source: "all", platform: null, mark: "end" })).toBe(false);
    expect(platformCounts([end, release({ id: "series:2" })], { source: "all", platform: null, mark: "end" })).toEqual([{ name: "Netflix", count: 1 }]);
    expect(parseReleases({ entries: [{ ...end, mark: "x" }] })!.entries[0]!.mark).toBeUndefined();
  });

  it("dit si la dernière sortie d'un titre suivi terminait la saison", () => {
    const past = release({ day: "2026-12-20", mark: "end" });
    const [group] = groupFollowed([toFollowed(past.id, [past])!], [past], "2026-12-29", "2027-01-03");
    expect(group!.rows[0]).toMatchObject({ last: "2026-12-20", ended: true });
  });
});

describe("titres suivis", () => {
  const today = "2026-12-29";
  const followed = (id: string, entries: Release[]) => toFollowed(id, entries)!;

  it("garde de quoi afficher un titre sorti du calendrier", () => {
    const known = followed("series:1", [release({ poster: POSTER }), release({ day: "2027-01-05" })]);
    expect(known).toEqual({ id: "series:1", source: "series", title: "Titre", platforms: ["Netflix"], poster: POSTER, lastDay: "2027-01-05" });
    expect(toFollowed("series:1", [], known)).toEqual(known);
    expect(toFollowed("series:1", [release({ title: "Nouveau titre" })], known)).toMatchObject({ title: "Nouveau titre", poster: POSTER, lastDay: "2027-01-05" });
    expect(toFollowed("series:9", [])).toBeNull();
  });

  it("relit la liste enregistrée en écartant ce qui est abîmé", () => {
    const ok = followed("series:1", [release()]);
    expect(parseFollowed([ok, ok, { ...ok, id: "x" }, { ...ok, id: "series:2", lastDay: 5 }, null])).toEqual([ok]);
    expect(parseFollowed({})).toEqual([]);
  });

  it("regroupe par prochaine sortie", () => {
    const entries = [
      release({ day: "2027-01-05", detail: "Épisode 7" }), release(),
      release({ id: "series:2", title: "B", day: "2027-01-10" }),
      release({ id: "series:3", title: "C", day: "2026-12-24" }),
      release({ id: "anime:4", source: "anime", title: "D", day: "2027-01-03", ts: 1 }),
    ];
    const gone = { ...followed("series:3", entries), id: "series:5", title: "A", lastDay: "2026-11-01" };
    const groups = groupFollowed([...["series:2", "series:3", "anime:4", "series:1"].map((id) => followed(id, entries)), gone], entries, today, "2027-01-03");
    expect(groups.map((g) => [g.id, g.rows.map((r) => r.title.id)])).toEqual([["week", ["series:1", "anime:4"]], ["later", ["series:2"]], ["none", ["series:5", "series:3"]]]);
    expect(groups[0]!.rows[0]!.then?.detail).toBe("Épisode 7");
    expect(groups[2]!.rows.map((r) => r.last)).toEqual(["2026-11-01", "2026-12-24"]);
    expect(groupFollowed([], entries, today, "2027-01-03")).toEqual([]);
  });

  it("dit quand, sans date inutile", () => {
    expect(formatWhen({ day: today }, today)).toBe("Aujourd'hui");
    expect(formatWhen({ day: "2026-12-30", ts: Date.parse("2026-12-30T14:00:00Z") / 1000 }, today)).toBe("Demain à 15:00");
    expect(formatWhen({ day: "2027-01-01" }, today)).toBe("Vendredi 1er janvier");
  });
});

describe("titres et plateformes masqués", () => {
  const entries = [
    release({ id: "series:1", title: "Alpha" }),
    release({ id: "series:2", title: "Bravo", platforms: ["Netflix", "Disney+"] }),
    release({ id: "series:3", title: "Charlie", platforms: ["Disney+"] }),
    release({ id: "movies:4", source: "movies", title: "Delta", detail: "Film", platforms: [] }),
  ];
  const open = (init: Record<string, string> = {}) => {
    const storage = memStorage({ [RELEASES_STORAGE_KEY]: JSON.stringify({ updatedAt: NOW, entries }), ...init });
    return { storage, store: new ReleasesStore(async () => ({}), storage, () => NOW, async () => []) };
  };
  const shown = (s: ReleasesStore) => s.all.map((r) => r.title).join(" ");

  it("masque un titre, le retire de Ma liste, et annule les deux", () => {
    const { store, storage } = open();
    store.toggleFollow("series:1");
    store.hideTitle("series:1");
    expect(shown(store)).toBe("Bravo Charlie Delta");
    expect(store.followed).toEqual([]);
    expect(store.undoLabel).toBe("« Alpha » masqué");
    expect(open(Object.fromEntries(storage.m)).store.isHidden("series:1")).toBe(true);

    store.undoHide();
    expect(shown(store)).toBe("Alpha Bravo Charlie Delta");
    expect(store.isFollowed("series:1")).toBe(true);
    expect(store.undoLabel).toBeNull();
    expect(JSON.parse(storage.m.get(HIDDEN_STORAGE_KEY)!)).toEqual({ titles: [], platforms: [] });
  });

  it("masque une plateforme, sauf les sorties disponibles ailleurs et les titres suivis", () => {
    const { store } = open();
    store.toggleFollow("series:3");
    store.togglePlatform("Disney+");
    store.hidePlatform("Disney+");
    expect(store.platform).toBeNull();
    expect(shown(store)).toBe("Alpha Bravo Charlie Delta");
    store.toggleFollow("series:3");
    expect(shown(store)).toBe("Alpha Bravo Delta");
    store.hidePlatform("Netflix");
    expect(shown(store)).toBe("Delta");
    store.undoHide();
    expect(shown(store)).toBe("Alpha Bravo Delta");
  });

  it("traite les films sans plateforme comme une plateforme « VOD »", () => {
    const { store } = open();
    expect(platformCounts(store.all, store)).toContainEqual({ name: VOD, count: 1 });
    store.togglePlatform(VOD);
    expect(store.count("2026-12-29")).toBe(1);
    store.hidePlatform(VOD);
    expect(shown(store)).toBe("Alpha Bravo Charlie");
    expect(store.undoLabel).toBe("Films en VOD masqués");
  });

  it("trouve encore un titre masqué, et le réaffiche quand on le suit", () => {
    const { store } = open();
    store.hideTitle("series:1");
    store.query = "alpha";
    expect(store.found.map((t) => t.id)).toEqual(["series:1"]);
    expect(store.undoLabel).toBeNull(); // une recherche est une autre action
    store.toggleFollow("series:1");
    expect(store.isHidden("series:1")).toBe(false);
  });

  it("quitte la vue « Masqués » quand elle se vide", () => {
    const { store } = open();
    store.hideTitle("series:1");
    store.hidePlatform("Disney+");
    store.showHidden();
    store.showTitle("series:1");
    expect(store.shown).toBe("hidden");
    store.showPlatform("Disney+");
    expect(store.shown).toBe("week");
  });

  it("relit un enregistrement abîmé sans échouer", () => {
    for (const raw of [null, 3, "x", { titles: 1, platforms: {} }]) expect(parseHidden(raw)).toEqual({ titles: [], platforms: [] });
    expect(parseHidden({ platforms: ["Netflix", "Netflix", 4, ""] }).platforms).toEqual(["Netflix"]);
    expect(open({ [HIDDEN_STORAGE_KEY]: "{" }).store.hiddenCount).toBe(0);
  });
});

describe("store", () => {
  const setup = (init?: Record<string, string>) => {
    let now = NOW;
    const fetcher = vi.fn(async (): Promise<unknown> => ({ updatedAt: NOW, entries: [release(), release({ id: "movies:2", source: "movies", platforms: ["Disney+"] }), release({ id: "anime:99", source: "anime" })] }));
    const anime = vi.fn(async (_days: readonly string[]) => [release({ id: "anime:3", source: "anime" })]);
    const storage = memStorage(init);
    return { fetcher, anime, storage, store: new ReleasesStore(fetcher, storage, () => now, anime), advance: (ms: number) => { now += ms; } };
  };

  it("lit les animes à part, plus rarement, et ignore ceux du Worker", async () => {
    const { fetcher, anime, storage, store, advance } = setup();
    await store.refresh();
    expect(store.all.map((r) => r.id)).toEqual(["series:1", "movies:2", "anime:3"]);
    expect(anime.mock.calls[0]![0]).toHaveLength(35);
    advance(RELEASES_MAX_AGE_MS);
    await store.refresh();
    await store.refresh(true);
    expect([fetcher.mock.calls.length, anime.mock.calls.length]).toEqual([3, 1]);
    expect(store.all).toHaveLength(3);
    advance(ANIME_MAX_AGE_MS);
    await store.refresh();
    expect(anime).toHaveBeenCalledTimes(2);
    await new ReleasesStore(fetcher, storage, () => NOW + RELEASES_MAX_AGE_MS + ANIME_MAX_AGE_MS, anime).refresh();
    expect(anime).toHaveBeenCalledTimes(2);
  });

  it("garde ce qu'une source en panne avait donné, et montre l'autre", async () => {
    const { fetcher, anime, store, advance } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    anime.mockRejectedValueOnce(new Error("HTTP 429"));
    await store.refresh();
    expect([store.failed, store.all.map((r) => r.id)]).toEqual([true, ["series:1", "movies:2"]]);
    await store.refresh();
    expect(anime).toHaveBeenCalledTimes(1);
    advance(RELEASES_RETRY_MS);
    await store.refresh();
    expect([store.failed, store.all.length, fetcher.mock.calls.length]).toEqual([false, 3, 1]);

    fetcher.mockRejectedValue(new Error("hors ligne"));
    anime.mockResolvedValue([]); // une réponse vide n'efface rien
    advance(ANIME_MAX_AGE_MS);
    await store.refresh();
    expect([store.failed, store.all.length]).toEqual([true, 3]);
  });

  it("filtre les débuts et les fins, une saison entière comptant dans les deux", async () => {
    const { anime, store } = setup();
    anime.mockResolvedValue([release({ id: "anime:1", source: "anime", mark: "start" }), release({ id: "anime:2", source: "anime", mark: "end" }), release({ id: "anime:3", source: "anime", mark: "all" })]);
    await store.refresh();
    store.view = "list";
    store.toggleMark("end");
    expect([store.shown, store.byDay.get("2026-12-29")!.map((r) => r.id)]).toEqual(["week", ["anime:2", "anime:3"]]);
    store.toggleMark("start");
    expect(store.count("2026-12-29")).toBe(2);
    store.toggleMark("start");
    expect(store.count("2026-12-29")).toBe(5);
  });

  it("lit une fois, garde une copie, et ne relit qu'après une heure", async () => {
    const { fetcher, anime, storage, store, advance } = setup();
    await store.refresh();
    await store.refresh();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(store.count("2026-12-29")).toBe(3);
    const reopened = new ReleasesStore(fetcher, storage, () => NOW, anime);
    expect(reopened.all).toHaveLength(3);
    await reopened.refresh();
    expect(fetcher).toHaveBeenCalledTimes(1);
    advance(RELEASES_MAX_AGE_MS);
    await store.refresh();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("garde la dernière liste hors ligne et n'insiste pas", async () => {
    const { fetcher, store, advance } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await store.refresh();
    fetcher.mockRejectedValue(new Error("hors ligne"));
    advance(RELEASES_MAX_AGE_MS);
    await store.refresh();
    await store.refresh();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect([store.failed, store.loading, store.all.length]).toEqual([true, false, 3]);
    advance(RELEASES_RETRY_MS);
    await store.refresh();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("relit plus tôt une liste où il manque une source, même après un redémarrage", async () => {
    const { fetcher, anime, storage, store, advance } = setup();
    fetcher.mockResolvedValue({ updatedAt: NOW, entries: [release()] });
    await store.refresh();
    expect(store.all.map((e) => e.id)).toEqual(["series:1", "anime:3"]);
    await new ReleasesStore(fetcher, storage, () => NOW, anime).refresh();
    expect(fetcher).toHaveBeenCalledTimes(2);
    advance(RELEASES_RETRY_MS);
    await store.refresh();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("refuse une réponse inattendue et ignore une copie abîmée", async () => {
    const { fetcher, anime, store } = setup({ [RELEASES_STORAGE_KEY]: "{abîmé" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(store.loaded).toBe(false);
    fetcher.mockResolvedValue("<html>");
    anime.mockRejectedValue(new Error("HTTP 403"));
    await store.refresh();
    expect([store.loaded, store.failed]).toEqual([false, true]);
  });

  it("filtre par type et par plateforme, et reste dans les cinq semaines", async () => {
    const { store } = setup();
    await store.refresh();
    store.source = "movies";
    expect(store.count("2026-12-29")).toBe(1);
    store.togglePlatform("Netflix");
    expect(store.count("2026-12-29")).toBe(0);
    store.togglePlatform("Netflix");
    expect(store.platform).toBeNull();
    store.showWeek(9);
    expect(store.week).toBe(4);
    store.showWeek(-1);
    expect(store.week).toBe(0);
  });

  it("suit un titre, s'en souvient, et permet d'annuler un retrait", async () => {
    const { fetcher, anime, storage, store } = setup();
    await store.refresh();
    store.toggleFollow("series:1");
    store.toggleFollow("series:404");
    expect(store.followed.map((t) => t.id)).toEqual(["series:1"]);
    expect(store.followedByDay.get("2026-12-29")).toHaveLength(1);
    const reopened = new ReleasesStore(fetcher, storage, () => NOW, anime);
    expect(reopened.isFollowed("series:1")).toBe(true);

    const known = reopened.followed[0]!;
    fetcher.mockResolvedValue({ updatedAt: NOW, entries: [] });
    await reopened.refresh(true);
    reopened.toggleFollow("series:1");
    expect(JSON.parse(storage.m.get(FOLLOWED_STORAGE_KEY)!)).toEqual([]);
    reopened.toggleFollow("series:1", known);
    expect(reopened.followed).toEqual([known]);
  });

  it("laisse un titre suivi à sa place dans la journée", async () => {
    const { fetcher, store } = setup();
    fetcher.mockResolvedValue({ updatedAt: NOW, entries: [release({ id: "series:2", pop: 9 }), release({ id: "series:1", pop: 1 })] });
    await store.refresh();
    const order = () => store.byDay.get("2026-12-29")!.map((r) => r.id);
    expect(order()).toEqual(["anime:3", "series:2", "series:1"]);
    store.toggleFollow("series:1");
    expect(order()).toEqual(["anime:3", "series:2", "series:1"]);
  });

  it("revient à la semaine dès qu'on choisit un filtre ou une semaine", () => {
    const { store } = setup();
    store.platform = "Netflix";
    for (const act of [() => store.togglePlatform("Netflix"), () => store.showSource("anime"), () => store.showWeek(1)]) {
      store.view = "list";
      act();
      expect(store.view).toBe("week");
    }
    expect(store.platform).toBe("Netflix");
  });

  it("cherche sans tenir compte des filtres, puis revient à la vue d'avant", async () => {
    const { store } = setup();
    await store.refresh();
    const word = store.all[0]!.title.split(" ")[0]!;
    store.showList();
    store.platform = "Aucune";
    store.query = word;
    expect(store.shown).toBe("search");
    expect(store.found.length).toBeGreaterThan(0);
    store.query = " ";
    expect(store.shown).toBe("list");
  });

  it("efface la recherche dès qu'on choisit une vue, une semaine ou un filtre", () => {
    const { store } = setup();
    store.platform = "Netflix";
    for (const act of [() => store.togglePlatform("Netflix"), () => store.showSource("anime"), () => store.showWeek(1), () => store.showList()]) {
      store.query = "titre";
      act();
      expect(store.query).toBe("");
    }
    expect([store.platform, store.shown]).toEqual(["Netflix", "list"]);
  });

  it("fait avancer « aujourd'hui » quand l'app reste ouverte la nuit", async () => {
    const { store, advance } = setup();
    await store.refresh();
    advance(RELEASES_RETRY_MS);
    expect(store.today).toBe("2026-12-29");
    advance(13 * 60 * 60 * 1000 - RELEASES_RETRY_MS);
    await store.refresh();
    expect(store.today).toBe("2026-12-30");
  });
});
