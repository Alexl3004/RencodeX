import { describe, it, expect } from "vitest";
import { parseTmdbIdInput } from "../tmdbIdInput";

describe("parseTmdbIdInput", () => {
  it("nombre seul : identifiant sans type", () => {
    expect(parseTmdbIdInput("1429")).toEqual({ id: 1429, mediaType: null });
    expect(parseTmdbIdInput("  #1429 ")).toEqual({ id: 1429, mediaType: null });
  });
  it("lien de fiche : identifiant + type, slug et suffixes ignorés", () => {
    expect(parseTmdbIdInput("https://www.themoviedb.org/tv/1429-shingeki-no-kyojin")).toEqual({ id: 1429, mediaType: "tv" });
    expect(parseTmdbIdInput("https://www.themoviedb.org/movie/129")).toEqual({ id: 129, mediaType: "movie" });
    expect(parseTmdbIdInput("https://themoviedb.org/tv/1429/season/2?language=fr-FR")).toEqual({ id: 1429, mediaType: "tv" });
    expect(parseTmdbIdInput("http://www.themoviedb.org/tv/1429#x")).toEqual({ id: 1429, mediaType: "tv" });
  });
  it("préfixe tv/ ou movie/ sans adresse", () => {
    expect(parseTmdbIdInput("tv/1429")).toEqual({ id: 1429, mediaType: "tv" });
    expect(parseTmdbIdInput("Movie/129-chihiro")).toEqual({ id: 129, mediaType: "movie" });
  });
  it("refuse le vide, zéro, le texte, les décimaux, les identifiants démesurés", () => {
    for (const bad of ["", "  ", "0", "000", "abc", "12.5", "-3", "12345678901", "1429 1430"]) {
      expect(parseTmdbIdInput(bad), bad).toBeNull();
    }
  });
  it("refuse une adresse qui n'est pas TMDB ou sans identifiant", () => {
    expect(parseTmdbIdInput("https://example.com/tv/1429")).toBeNull();
    expect(parseTmdbIdInput("https://www.themoviedb.org/tv/")).toBeNull();
    expect(parseTmdbIdInput("https://www.themoviedb.org/person/1429")).toBeNull();
    expect(parseTmdbIdInput("https://www.themoviedb.org.evil.com/tv/1429")).toBeNull();
  });
});
