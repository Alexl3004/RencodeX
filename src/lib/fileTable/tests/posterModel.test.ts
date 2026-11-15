import { describe, expect, it } from "vitest";
import type { AppFile, RemoteKindResult } from "#lib/stores/types";
import { tmdbRefKey, workTmdbRef } from "#lib/fileTable/posterModel";

const remote = (provider_id: number | null, media_type: "tv" | "movie" | null = "tv", provider = "tmdb"): RemoteKindResult => ({
  provider, provider_id, media_type, title: "X", year: null, is_animation: false, original_language: null,
  origin_country: [], confidence: "exact", from_cache: false, fetched_at: null, stale: false,
});
const f = (r?: RemoteKindResult) => ({ remote_kind: r }) as Pick<AppFile, "remote_kind">;

describe("workTmdbRef", () => {
  it("workTmdbRef", () => {
    // ignore les fichiers sans verdict TMDB complet
    {
      expect(workTmdbRef([f(), f(remote(null)), f(remote(5, null)), f(remote(5, "tv", "other"))])).toBeNull();
    }
    // prend l'identifiant le plus fréquent, à égalité le premier
    {
      expect(workTmdbRef([f(remote(1)), f(remote(2)), f(remote(2))])).toEqual({ id: 2, mediaType: "tv" });
      expect(workTmdbRef([f(remote(1)), f(remote(2))])).toEqual({ id: 1, mediaType: "tv" });
    }
    // donne une clé de cache stable
    {
      expect(tmdbRefKey({ id: 82728, mediaType: "tv" })).toBe("tv:82728");
    }
  });
});
