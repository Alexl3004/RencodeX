import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

import { PosterStore, POSTERS_STORAGE_KEY, sanitizePosterCache } from "#lib/stores/app/posters.svelte";

const flush = () => new Promise((r) => setTimeout(r, 0));
function memStorage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}
const URL_A = "https://image.tmdb.org/t/p/w185/a.jpg";

describe("PosterStore", () => {
  it("PosterStore", async () => {
    // une requête à la fois, par œuvre, et mémorise le résultat localement
    {
      const calls: number[] = [];
      const st = memStorage();
      const s = new PosterStore(async (r) => { calls.push(r.id); return r.id === 1 ? URL_A : null; }, st);
      s.request({ id: 1, mediaType: "tv" });
      s.request({ id: 1, mediaType: "tv" });
      s.request({ id: 2, mediaType: "movie" });
      await flush(); await flush();
      expect(calls).toEqual([1, 2]);
      expect(s.get({ id: 1, mediaType: "tv" })).toEqual({ status: "ok", url: URL_A });
      expect(s.get({ id: 2, mediaType: "movie" })).toEqual({ status: "none" });
      expect(JSON.parse(st.m.get(POSTERS_STORAGE_KEY)!)).toEqual({ "tv:1": URL_A, "movie:2": null });
    }
    // relit le cache local sans nouvelle requête
    {
      const fetcher = vi.fn();
      const s = new PosterStore(fetcher, memStorage({ [POSTERS_STORAGE_KEY]: JSON.stringify({ "tv:1": URL_A }) }));
      s.request({ id: 1, mediaType: "tv" });
      expect(fetcher).not.toHaveBeenCalled();
      expect(s.get({ id: 1, mediaType: "tv" })).toEqual({ status: "ok", url: URL_A });
    }
    // une erreur donne le repli pour la session, sans être mémorisée
    {
      const st = memStorage();
      const s = new PosterStore(async () => { throw new Error("réseau"); }, st);
      s.request({ id: 3, mediaType: "tv" });
      await flush(); await flush();
      expect(s.get({ id: 3, mediaType: "tv" })).toEqual({ status: "none" });
      expect(st.m.get(POSTERS_STORAGE_KEY)).toBeUndefined();
    }
  });
});

describe("sanitizePosterCache", () => {
  it("écarte les clés et adresses invalides", () => {
    expect(sanitizePosterCache({ "tv:1": URL_A, "movie:2": null, x: URL_A, "tv:3": "https://evil.example/a.jpg" }))
      .toEqual([["tv:1", URL_A], ["movie:2", null]]);
    expect(sanitizePosterCache(null)).toEqual([]);
  });
});
