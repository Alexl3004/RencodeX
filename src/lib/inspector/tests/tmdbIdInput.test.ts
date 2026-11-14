import { describe, it, expect } from "vitest";
import { parseTmdbIdInput } from "../tmdbIdInput";
import { isTmdbPreview } from "#lib/stores/files/remoteKind";

describe("parseTmdbIdInput", () => {
  it("parseTmdbIdInput", () => {
    // nombre seul : identifiant sans type
    {
      expect(parseTmdbIdInput("1429")).toEqual({ id: 1429, mediaType: null });
      expect(parseTmdbIdInput("  #1429 ")).toEqual({ id: 1429, mediaType: null });
    }
    // lien de fiche : identifiant + type, slug et suffixes ignorés
    {
      expect(parseTmdbIdInput("https://www.themoviedb.org/tv/1429-shingeki-no-kyojin")).toEqual({ id: 1429, mediaType: "tv" });
      expect(parseTmdbIdInput("https://www.themoviedb.org/movie/129")).toEqual({ id: 129, mediaType: "movie" });
      expect(parseTmdbIdInput("https://themoviedb.org/tv/1429/season/2?language=fr-FR")).toEqual({ id: 1429, mediaType: "tv" });
      expect(parseTmdbIdInput("http://www.themoviedb.org/tv/1429#x")).toEqual({ id: 1429, mediaType: "tv" });
    }
    // préfixe tv/ ou movie/ sans adresse
    {
      expect(parseTmdbIdInput("tv/1429")).toEqual({ id: 1429, mediaType: "tv" });
      expect(parseTmdbIdInput("Movie/129-chihiro")).toEqual({ id: 129, mediaType: "movie" });
    }
    // refuse le vide, zéro, le texte, les décimaux, les identifiants démesurés
    {
      for (const bad of ["", "  ", "0", "000", "abc", "12.5", "-3", "12345678901", "1429 1430"]) {
        expect(parseTmdbIdInput(bad), bad).toBeNull();
      }
    }
    // refuse une adresse qui n'est pas TMDB ou sans identifiant
    {
      expect(parseTmdbIdInput("https://example.com/tv/1429")).toBeNull();
      expect(parseTmdbIdInput("https://www.themoviedb.org/tv/")).toBeNull();
      expect(parseTmdbIdInput("https://www.themoviedb.org/person/1429")).toBeNull();
      expect(parseTmdbIdInput("https://www.themoviedb.org.evil.com/tv/1429")).toBeNull();
    }
  });
});

describe("isTmdbPreview", () => {
  const remote = { provider: "tmdb", provider_id: 1, media_type: "tv", title: "X", year: 2020, is_animation: false, original_language: null, origin_country: [], confidence: "exact", from_cache: false, fetched_at: null, stale: false };
  const ok = { remote, original_title: "X", overview: "", poster_url: "https://image.tmdb.org/t/p/w185/a.jpg", seasons: 1, episodes: null };
  it("isTmdbPreview", () => {
    // accepte un aperçu complet, avec ou sans affiche
    {
      expect(isTmdbPreview(ok)).toBe(true);
      expect(isTmdbPreview({ ...ok, poster_url: null })).toBe(true);
    }
    // refuse une affiche hors CDN TMDB, un verdict mal formé, un objet incomplet
    {
      expect(isTmdbPreview({ ...ok, poster_url: "https://evil.example/a.jpg" })).toBe(false);
      expect(isTmdbPreview({ ...ok, remote: { ...remote, confidence: "maybe" } })).toBe(false);
      expect(isTmdbPreview({ remote })).toBe(false);
      expect(isTmdbPreview(null)).toBe(false);
    }
  });
});
