import { describe, it, expect } from "vitest";
import {
  DETECTION_DEFAULTS, TMDB_ATTRIBUTION_EN, TMDB_ATTRIBUTION_FR, activationStatus, formatCacheSize, formatEntries,
  formatTtl, isDetectionActive, parseDetection, withDetection,
} from "../detectionModel";

const NB = "\u00A0";

describe("parseDetection", () => {
  it("parseDetection", () => {
    // bloc absent ou invalide → valeurs d'usine (désactivée, 90 / 7 jours)
    {
      for (const raw of [undefined, null, 42, "x", []]) expect(parseDetection(raw)).toEqual(DETECTION_DEFAULTS);
    }
    // lit les champs valides et corrige les TTL aberrants
    {
      expect(parseDetection({ enabled: true, tmdb_api_key: "abc", ttl_found_days: 30, ttl_miss_days: 3 }))
        .toEqual({ enabled: true, tmdb_api_key: "abc", ttl_found_days: 30, ttl_miss_days: 3, use_cache_when_disabled: true });
      expect(parseDetection({ use_cache_when_disabled: false }).use_cache_when_disabled).toBe(false);
      expect(parseDetection({ use_cache_when_disabled: "non" }).use_cache_when_disabled).toBe(true);
      expect(parseDetection({ enabled: "yes", ttl_found_days: 0, ttl_miss_days: -2 })).toEqual(DETECTION_DEFAULTS);
    }
  });
});

describe("isDetectionActive (même règle que DetectionConfig::is_active)", () => {
  it("activée ET clé non vide", () => {
    expect(isDetectionActive({ enabled: true, tmdb_api_key: "k" })).toBe(true);
    expect(isDetectionActive({ enabled: true, tmdb_api_key: "   " })).toBe(false);
    expect(isDetectionActive({ enabled: false, tmdb_api_key: "k" })).toBe(false);
  });
});

describe("withDetection", () => {
  it("withDetection", () => {
    // ne change que le bloc detection et conserve le reste de la config
    {
      const cur = { ffmpeg_path: "C:\\ff.exe", detection: { enabled: false, tmdb_api_key: "k", ttl_found_days: 60, ttl_miss_days: 5 } };
      const next = withDetection(cur, { enabled: true });
      expect(next.ffmpeg_path).toBe("C:\\ff.exe");
      expect(next.detection).toEqual({ enabled: true, tmdb_api_key: "k", ttl_found_days: 60, ttl_miss_days: 5, use_cache_when_disabled: true });
    }
    // config sans bloc : repart des valeurs d'usine
    {
      expect(withDetection({}, { tmdb_api_key: "k" }).detection).toEqual({ ...DETECTION_DEFAULTS, tmdb_api_key: "k" });
    }
  });
});

describe("formats du groupe Cache", () => {
  it("formats du groupe Cache", () => {
    // taille : « ≈ N Ko de données », arrondie, 0 seulement si vide
    {
      expect(formatCacheSize(0)).toBe(`≈${NB}0${NB}Ko de données`);
      expect(formatCacheSize(1)).toBe(`≈${NB}1${NB}Ko de données`);
      expect(formatCacheSize(2048)).toBe(`≈${NB}2${NB}Ko de données`);
      expect(formatCacheSize(10 * 1024 * 1024)).toBe(`≈${NB}10${NB}240${NB}Ko de données`);
      expect(formatCacheSize(Number.NaN)).toBe(`≈${NB}0${NB}Ko de données`);
    }
    // entrées : singulier / pluriel
    {
      expect(formatEntries(0)).toBe(`0${NB}entrée`);
      expect(formatEntries(1)).toBe(`1${NB}entrée`);
      expect(formatEntries(1234)).toBe(`1${NB}234${NB}entrées`);
    }
    // TTL : durées trouvé / introuvable
    {
      expect(formatTtl({ ttl_found_days: 90, ttl_miss_days: 7 })).toBe(`90${NB}jours si trouvé · 7${NB}jours sinon`);
      expect(formatTtl({ ttl_found_days: 1, ttl_miss_days: 1 })).toBe(`1${NB}jour si trouvé · 1${NB}jour sinon`);
    }
    // aucune valeur volatile « dernière purge » n'est exposée
    {
      expect(Object.keys({ formatCacheSize, formatEntries, formatTtl }).join()).not.toMatch(/purge/i);
    }
  });
});

describe("activationStatus", () => {
  it("distingue désactivée / activée sans clé / active", () => {
    expect(activationStatus({ enabled: false, tmdb_api_key: "k" })).toMatch(/^Désactivée/);
    expect(activationStatus({ enabled: true, tmdb_api_key: "" })).toMatch(/sans clé API/);
    expect(activationStatus({ enabled: true, tmdb_api_key: "k" })).toMatch(/^Active/);
  });
});

describe("attribution TMDB", () => {
  it("texte anglais officiel exact, traduction française distincte", () => {
    expect(TMDB_ATTRIBUTION_EN).toBe("This product uses the TMDB API but is not endorsed or certified by TMDB.");
    expect(TMDB_ATTRIBUTION_FR).toBe("Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.");
  });
});
