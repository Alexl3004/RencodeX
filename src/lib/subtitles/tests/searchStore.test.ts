import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Tauri simulé : commandes OpenSubtitles + événements capturés ───────────────────────────────
const calls: { cmd: string; args: any }[] = [];
const handlers: Record<string, (e: { payload: any }) => void> = {};
let downloadImpl: () => Promise<any> = () => Promise.resolve({ path: "C:\\cache\\a.srt", remaining: 19, reset_at: null, file_name: "a.srt", from_cache: false });
let quotaRemaining: number | null = 19;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: any) => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "compute_moviehash": return Promise.resolve("0123456789abcdef");
      case "search_subtitles": return Promise.resolve();
      case "download_subtitle": return downloadImpl();
      case "get_opensubtitles_quota": return Promise.resolve({ remaining: quotaRemaining, reset_at: null });
      case "load_config": return Promise.resolve({});
      default: return Promise.resolve(undefined);
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((name: string, cb: (e: { payload: any }) => void) => { handlers[name] = cb; return Promise.resolve(() => {}); }),
}));

const file = (path = "C:\\v\\Film.2001.mkv") =>
  ({ path, filename: path.split("\\").pop(), status: "ready", cleaned: { title: "Film", year: "2001", season_episode: "" }, remote_kind: { provider: "tmdb", provider_id: 129, media_type: "movie", year: 2001, confidence: "exact" } }) as any;

const result = (o: object = {}) => ({ file_id: 1, language: "fr", release: "R", download_count: 1, upload_date: "2025-01-01T00:00:00Z", ...o });
const emitResult = (epoch: number, results: any[], extra: object = {}) =>
  handlers["opensubtitles-search-result"]({ payload: { epoch, key: "k", request: {}, status: results.length ? "found" : "not_found", results, from_cache: false, error: null, ...extra } });
const emitDone = (epoch: number) => handlers["opensubtitles-search-done"]({ payload: { epoch, requests: 1, found: 1, not_found: 0, errors: 0, skipped: 0 } });

let s: typeof import("../searchStore.svelte").subtitleSearch;

beforeEach(async () => {
  calls.length = 0;
  for (const k of Object.keys(handlers)) delete handlers[k];
  quotaRemaining = 19;
  downloadImpl = () => Promise.resolve({ path: "C:\\cache\\a.srt", remaining: 19, reset_at: null, file_name: "a.srt", from_cache: false });
  vi.resetModules();
  s = (await import("../searchStore.svelte")).subtitleSearch;
});

const searchCall = () => calls.find((c) => c.cmd === "search_subtitles");

describe("startSearch", () => {
  it("startSearch", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      for (const k of Object.keys(handlers)) delete handlers[k];
      quotaRemaining = 19;
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\a.srt", remaining: 19, reset_at: null, file_name: "a.srt", from_cache: false });
      vi.resetModules();
      s = (await import("../searchStore.svelte")).subtitleSearch;
    };
    // construit la requête depuis l'AppFile (identifiants TMDB, hash calculé, nom, année, type, langues)
    {
      await resetBeforeTest();
      const p = s.startSearch(file());
      await vi.waitFor(() => expect(searchCall()).toBeTruthy());
      const { requests, epoch } = searchCall()!.args;
      expect(requests).toEqual([{ languages: ["fr"], tmdb_id: 129, type: "movie", year: 2001, filename: "Film.2001.mkv", moviehash: "0123456789abcdef" }]);
      expect(epoch).toBe(s._epoch);
      expect(s.forFile("C:\\v\\Film.2001.mkv").status).toBe("searching");
      emitResult(epoch, [result()]);
      emitDone(epoch);
      await p;
      const done = s.forFile("C:\\v\\Film.2001.mkv");
      expect(done.status).toBe("done");
      expect(done.results).toHaveLength(1);
    }
    // continue sans hash si le calcul échoue (le fichier n'est pas bloquant)
    {
      await resetBeforeTest();
      const core = await import("@tauri-apps/api/core");
      (core.invoke as any).mockImplementationOnce(() => Promise.reject("illisible"));
      const p = s.startSearch(file());
      await vi.waitFor(() => expect(searchCall()).toBeTruthy());
      expect(searchCall()!.args.requests[0].moviehash).toBeUndefined();
      emitDone(searchCall()!.args.epoch);
      await p;
    }
    // une erreur de recherche passe en « error » ; un quota épuisé en « quota_exhausted »
    {
      await resetBeforeTest();
      let p = s.startSearch(file("C:\\v\\a.mkv"));
      await vi.waitFor(() => expect(searchCall()).toBeTruthy());
      let epoch = searchCall()!.args.epoch;
      emitResult(epoch, [], { status: "error", error: "OpenSubtitles est injoignable." });
      emitDone(epoch);
      await p;
      expect(s.forFile("C:\\v\\a.mkv")).toMatchObject({ status: "error", error: "OpenSubtitles est injoignable." });
  
      calls.length = 0;
      p = s.startSearch(file("C:\\v\\b.mkv"));
      await vi.waitFor(() => expect(searchCall()).toBeTruthy());
      epoch = searchCall()!.args.epoch;
      emitResult(epoch, [], { status: "error", error: "Quota de téléchargements OpenSubtitles épuisé." });
      emitDone(epoch);
      await p;
      expect(s.forFile("C:\\v\\b.mkv").status).toBe("quota_exhausted");
      expect(s.quotaExhausted).toBe(true);
    }
  });
});

describe("epoch et annulation", () => {
  it("epoch et annulation", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      for (const k of Object.keys(handlers)) delete handlers[k];
      quotaRemaining = 19;
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\a.srt", remaining: 19, reset_at: null, file_name: "a.srt", from_cache: false });
      vi.resetModules();
      s = (await import("../searchStore.svelte")).subtitleSearch;
    };
    // ignore les résultats d'une époque révolue
    {
      await resetBeforeTest();
      void s.startSearch(file());
      await vi.waitFor(() => expect(searchCall()).toBeTruthy());
      const old = searchCall()!.args.epoch;
      s.cancelSearch();
      emitResult(old, [result()]);
      expect(s.forFile("C:\\v\\Film.2001.mkv").results).toEqual([]);
    }
    // cancelSearch incrémente l'époque et ignore le résultat suivant, même « done »
    {
      await resetBeforeTest();
      const p = s.startSearch(file());
      await vi.waitFor(() => expect(searchCall()).toBeTruthy());
      const before = s._epoch;
      s.cancelSearch();
      expect(s._epoch).toBe(before + 1);
      emitResult(before, [result()]);
      emitDone(before);
      await p;
      const f = s.forFile("C:\\v\\Film.2001.mkv");
      expect(f.results).toEqual([]);
      expect(f.status).toBe("idle");
    }
    // plusieurs fichiers : une recherche à la fois, chacune avec sa propre époque
    {
      await resetBeforeTest();
      const p = s.startSearches([file("C:\\v\\a.mkv"), file("C:\\v\\b.mkv")]);
      await vi.waitFor(() => expect(calls.filter((c) => c.cmd === "search_subtitles")).toHaveLength(1));
      const e1 = searchCall()!.args.epoch;
      emitResult(e1, [result({ file_id: 1 })]);
      emitDone(e1);
      await vi.waitFor(() => expect(calls.filter((c) => c.cmd === "search_subtitles")).toHaveLength(2));
      const e2 = calls.filter((c) => c.cmd === "search_subtitles")[1].args.epoch;
      expect(e2).toBeGreaterThan(e1);
      emitResult(e2, [result({ file_id: 2 })]);
      emitDone(e2);
      await p;
      expect(s.forFile("C:\\v\\a.mkv").results[0].file_id).toBe(1);
      expect(s.forFile("C:\\v\\b.mkv").results[0].file_id).toBe(2);
    }
  });
});

describe("searchAgain", () => {
  const searchCalls = () => calls.filter((c) => c.cmd === "search_subtitles");
  const answer = async (n: number, id: number) => {
    await vi.waitFor(() => expect(searchCalls()).toHaveLength(n));
    const { epoch } = searchCalls()[n - 1].args;
    emitResult(epoch, [result({ file_id: id })]);
    emitDone(epoch);
  };

  it("relance un fichier sans abandonner les autres", async () => {
    const p = s.startSearches([file("a"), file("b")]);
    await answer(1, 1);
    void s.searchAgain([file("a")], () => ({ work: { type: "tv", id: 5, title: "" }, season: 1, episode: 2 }));
    await answer(2, 2);
    await answer(3, 3);
    await p;
    // Le fichier corrigé passe devant ceux qui attendent.
    expect(searchCalls()[1].args.requests[0]).toMatchObject({ parent_tmdb_id: 5, season_number: 1, episode_number: 2 });
    expect(s.forFile("a")).toMatchObject({ status: "done", results: [{ file_id: 2 }] });
    expect(s.forFile("b")).toMatchObject({ status: "done", results: [{ file_id: 3 }] });
  });

  it("ignore la réponse à l'ancienne demande du même fichier", async () => {
    const p = s.startSearches([file("a")]);
    await vi.waitFor(() => expect(searchCalls()).toHaveLength(1));
    const old = searchCalls()[0].args.epoch;
    void s.searchAgain([file("a")]);
    emitResult(old, [result({ file_id: 9 })]);
    emitDone(old);
    await answer(2, 2);
    await p;
    expect(s.forFile("a").results.map((r) => r.file_id)).toEqual([2]);
  });
});

describe("download", () => {
  it("download", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      for (const k of Object.keys(handlers)) delete handlers[k];
      quotaRemaining = 19;
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\a.srt", remaining: 19, reset_at: null, file_name: "a.srt", from_cache: false });
      vi.resetModules();
      s = (await import("../searchStore.svelte")).subtitleSearch;
    };
    // succès : état « done » et quota mis à jour via get_opensubtitles_quota
    {
      await resetBeforeTest();
      quotaRemaining = 18;
      expect(await s.download(42)).toBe(true);
      expect(calls.find((c) => c.cmd === "download_subtitle")!.args).toEqual({ fileId: 42 });
      expect(s.downloads[42]).toMatchObject({ state: "done", fileName: "a.srt" });
      expect(s.quota?.remaining).toBe(18);
      expect(s.quotaExhausted).toBe(false);
    }
    // 406 : quota épuisé (heure lue dans le message) ; les téléchargements suivants sont refusés sans appel
    {
      await resetBeforeTest();
      downloadImpl = () => Promise.reject("Quota de téléchargements OpenSubtitles épuisé (remise à zéro : 2026-11-06T00:00:00Z).");
      expect(await s.download(1)).toBe(false);
      expect(s.quotaExhausted).toBe(true);
      expect(s.quota).toEqual({ remaining: 0, reset_at: "2026-11-06T00:00:00Z" });
      calls.length = 0;
      expect(await s.download(2)).toBe(false);
      expect(calls.some((c) => c.cmd === "download_subtitle")).toBe(false);
    }
    // erreur réseau : état « error » avec message, quota non épuisé, nouvel essai possible
    {
      await resetBeforeTest();
      downloadImpl = () => Promise.reject("OpenSubtitles est injoignable.");
      expect(await s.download(7)).toBe(false);
      expect(s.downloads[7]).toEqual({ state: "error", message: "OpenSubtitles est injoignable." });
      expect(s.quotaExhausted).toBe(false);
      downloadImpl = () => Promise.resolve({ path: "p", remaining: 5, reset_at: null, file_name: "x.srt", from_cache: false });
      expect(await s.download(7)).toBe(true);
      expect(s.downloads[7].state).toBe("done");
    }
  });
});
