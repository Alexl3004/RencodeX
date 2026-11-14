import { describe, it, expect } from "vitest";
import {
  applyTmdbToCleaned, sanitizeTmdbTitle, tmdbIdTag, tmdbNamingOf,
} from "../tmdbNaming";
import { buildOutputName, buildOutputNameFromTemplate, DEFAULT_TAG_ORDER } from "../naming";
import type { CleanedName, RemoteKindResult } from "../types";

const cleaned: CleanedName = {
  title: "spirited away", year: "", season_episode: "", edition: "", resolution: "1080p",
  source: "BluRay", hdr: "", provider: "", audio_tags: "", suggested: "",
};

const remote = (over: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 129, media_type: "movie", title: "Le Voyage de Chihiro", year: 2001,
  is_animation: true, original_language: "ja", origin_country: ["JP"], confidence: "exact",
  from_cache: false, fetched_at: null, stale: false, ...over,
} as RemoteKindResult);

describe("sanitizeTmdbTitle", () => {
  it("neutralise les caractères interdits", () => {
    expect(sanitizeTmdbTitle("Mission: Impossible")).toBe("Mission - Impossible");
    expect(sanitizeTmdbTitle("Fate/Zero")).toBe("Fate Zero");
    expect(sanitizeTmdbTitle('Who? "Me" <3 *')).toBe("Who Me 3");
    expect(sanitizeTmdbTitle("Titre...")).toBe("Titre");
  });
});

describe("tmdbNamingOf", () => {
  it("tmdbNamingOf", () => {
    // source fichier : seulement l'identifiant, et seulement si exact
    {
      expect(tmdbNamingOf(remote(), "resolved", "file")).toEqual({ title: null, year: null, id: 129, mediaType: "movie" });
      expect(tmdbNamingOf(remote({ confidence: "close" }), "resolved", "file")).toBeNull();
    }
    // tmdb_exact : titre + année si exact, rien si proche
    {
      expect(tmdbNamingOf(remote(), "resolved", "tmdb_exact")?.title).toBe("Le Voyage de Chihiro");
      expect(tmdbNamingOf(remote({ confidence: "close" }), "resolved", "tmdb_exact")).toBeNull();
    }
    // tmdb_close accepte proche, jamais ambigu / aucun résultat / injoignable / absent
    {
      expect(tmdbNamingOf(remote({ confidence: "close" }), "resolved", "tmdb_close")?.id).toBe(129);
      expect(tmdbNamingOf(remote({ confidence: "ambiguous" }), "resolved", "tmdb_close")).toBeNull();
      expect(tmdbNamingOf(remote({ confidence: "none", provider_id: null }), "resolved", "tmdb_close")).toBeNull();
      expect(tmdbNamingOf(remote(), "unreachable", "tmdb_close")).toBeNull();
      expect(tmdbNamingOf(undefined, undefined, "tmdb_close")).toBeNull();
    }
  });
});

describe("applyTmdbToCleaned / tmdbIdTag", () => {
  it("applyTmdbToCleaned / tmdbIdTag", () => {
    // remplace titre et année ; garde l'objet sans apport
    {
      const t = tmdbNamingOf(remote(), "resolved", "tmdb_exact");
      expect(applyTmdbToCleaned(cleaned, t)).toMatchObject({ title: "Le Voyage de Chihiro", year: "2001" });
      expect(applyTmdbToCleaned(cleaned, null)).toBe(cleaned);
      expect(applyTmdbToCleaned(cleaned, tmdbNamingOf(remote(), "resolved", "file"))).toBe(cleaned);
    }
    // format {tmdb-ID}
    {
      expect(tmdbIdTag({ title: null, year: null, id: 129, mediaType: "movie" })).toBe("{tmdb-129}");
      expect(tmdbIdTag(null)).toBe("");
    }
  });
});

describe("nom de sortie avec TMDB", () => {
  const t = tmdbNamingOf(remote(), "resolved", "tmdb_exact");
  it("nom de sortie avec TMDB", () => {
    // sans option : nom historique inchangé
    {
      const n = buildOutputName(cleaned, "VF", "S01E01", "AAC", DEFAULT_TAG_ORDER, "", {});
      expect(n).toContain("spirited away");
      expect(n).not.toContain("tmdb");
    }
    // titre TMDB sans ID par défaut
    {
      const n = buildOutputName(cleaned, "VF", "S01E01", "AAC", DEFAULT_TAG_ORDER, "", { tmdb: t });
      expect(n.startsWith("Le Voyage de Chihiro (2001)")).toBe(true);
      expect(n).not.toContain("{tmdb-");
    }
    // ID inséré après l'année quand l'option est active
    {
      const n = buildOutputName(cleaned, "VF", "S01E01", "AAC", DEFAULT_TAG_ORDER, "", { tmdb: t, tmdbIdInName: true });
      expect(n.startsWith("Le Voyage de Chihiro (2001) {tmdb-129}")).toBe(true);
    }
    // template libre : {tmdbid} rempli, vide sans identifiant
    {
      const withId = buildOutputNameFromTemplate("{title} {year} {tmdbid}", cleaned, "", "S01E01", "AAC", "", { tmdb: t });
      expect(withId).toBe("Le Voyage de Chihiro (2001) {tmdb-129}");
      const without = buildOutputNameFromTemplate("{title} {tmdbid}", cleaned, "", "S01E01", "AAC", "", {});
      expect(without).toBe("spirited away");
    }
  });
});
