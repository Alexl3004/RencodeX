import { describe, it, expect } from "vitest";
import {
  DETECTION_AMBIGUOUS_TEXT, detectionMixSummary, detectionSummaryLine, detectionView, refreshLabel,
  refreshableFiles, detectLabel, requestView, tmdbUrl,
} from "../detectionView";
import type { AppFile, RemoteKindResult } from "#lib/stores/types";

const MIN = 60;
const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 82728, media_type: "tv", title: "Bluey", year: 2018, is_animation: true,
  original_language: "en", origin_country: ["AU"], confidence: "exact", from_cache: false,
  fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
});

/** « Bluey - 12 » : épisode d'une série d'animation occidentale (heuristique seule → Animé). */
const bluey = (o: Partial<AppFile> = {}): AppFile => ({
  path: "C:\\TV\\Bluey\\Bluey - 12.mkv", filename: "Bluey - 12.mkv", size_mb: 1, duration_secs: 7 * MIN, fps: 24,
  audio_langs: ["eng"], sub_langs: [], streams: [], status: "ready", output_name: "x", output_ext: ".mkv",
  sub_extract_status: "none", external_subs: [], cleaned: { title: "Bluey", season_episode: "E12", year: "" } as any, ...o,
} as AppFile);
/** Épisode de série ordinaire : aucun indice d'animation. */
const show = (o: Partial<AppFile> = {}): AppFile => bluey({
  path: "C:\\TV\\Show\\Show.S01E03.mkv", filename: "Show.S01E03.mkv", duration_secs: 45 * MIN,
  cleaned: { title: "Show", season_episode: "S01E03", year: "" } as any, ...o,
});
/** Film d'animation japonais en VF seule (cas D). */
const chihiro = (o: Partial<AppFile> = {}): AppFile => bluey({
  path: "C:\\Films\\Le.Voyage.de.Chihiro.2001.MULTi.mkv", filename: "Le.Voyage.de.Chihiro.2001.MULTi.mkv",
  audio_langs: ["fre"], duration_secs: 125 * MIN,
  cleaned: { title: "Le Voyage de Chihiro", season_episode: "", year: "2001" } as any, ...o,
});

describe("detectionView — source « base » (exacte)", () => {
  const f = bluey({ remote_kind: remote(), remote_state: "resolved" });
  const v = detectionView(f, true);
  it("detectionView — source « base » (exacte)", () => {
    // type, source et confiance
    {
      expect(v).toMatchObject({ typeLabel: "Série d'animation", source: "remote", sourceLabel: "Base TMDB", confidenceLabel: "Exacte" });
      expect(v).toMatchObject({ disabled: false, unreachable: false, overridden: false, ambiguousNote: null });
    }
    // œuvre reconnue : titre, année, id TMDB, lien /tv/<id>
    {
      expect(v.work).toEqual({ title: "Bluey", year: 2018, id: 82728, kindLabel: "Série", url: "https://www.themoviedb.org/tv/82728" });
    }
    // raisons : celles de resolveDetection, base en tête de décision
    {
      expect(v.reasons.length).toBeGreaterThan(0);
      expect(v.reasons.some((r) => r.includes("base (exacte)"))).toBe(true);
    }
    // film : lien /movie/<id> et libellé « Film »
    {
      const m = detectionView(chihiro({ remote_kind: remote({ provider_id: 129, media_type: "movie", title: "Le Voyage de Chihiro", year: 2001, original_language: "ja", origin_country: [] }), remote_state: "resolved" }), true);
      expect(m.typeLabel).toBe("Film d'animation");
      expect(m.work).toMatchObject({ kindLabel: "Film", url: "https://www.themoviedb.org/movie/129", id: 129 });
    }
  });
});

describe("detectionView — source « base » (proche)", () => {
  it("œuvre affichée, confiance « Proche », source base quand le verdict pèse dans la décision", () => {
    const v = detectionView(bluey({ remote_kind: remote({ confidence: "close" }), remote_state: "resolved" }), true);
    expect(v).toMatchObject({ source: "remote", sourceLabel: "Base TMDB", confidenceLabel: "Proche", typeLabel: "Série d'animation" });
    expect(v.work?.url).toBe("https://www.themoviedb.org/tv/82728");
  });
});

describe("detectionView — résultat ambigu / aucun résultat", () => {
  it("detectionView — résultat ambigu / aucun résultat", () => {
    // ambigu : verdict ignoré (source heuristique), pas d'œuvre, texte « Résultat ambigu »
    {
      const v = detectionView(bluey({ remote_kind: remote({ confidence: "ambiguous" }), remote_state: "resolved" }), true);
      expect(v).toMatchObject({ source: "heuristic", confidenceLabel: "Ambiguë", ambiguousNote: DETECTION_AMBIGUOUS_TEXT, work: null });
      expect(DETECTION_AMBIGUOUS_TEXT.startsWith("Résultat ambigu")).toBe(true);
    }
    // aucun résultat : « Aucun résultat », pas d'œuvre
    {
      const v = detectionView(bluey({ remote_kind: remote({ confidence: "none", provider_id: null, media_type: null, title: "", year: null, is_animation: false }), remote_state: "resolved" }), true);
      expect(v).toMatchObject({ source: "heuristic", confidenceLabel: "Aucun résultat", work: null });
    }
  });
});

describe("detectionView — correction manuelle", () => {
  it("detectionView — correction manuelle", () => {
    // type forcé : source « Forcé manuellement », overridden
    {
      const v = detectionView(show({ content_kind_override: "movie" }), true);
      expect(v).toMatchObject({ source: "override", sourceLabel: "Forcé manuellement", overridden: true, typeLabel: "Film" });
    }
    // animation forcée seule : même source override
    {
      expect(detectionView(show({ animation_override: true }), true)).toMatchObject({ source: "override", overridden: true, typeLabel: "Série d'animation" });
    }
    // l'override prime sur le verdict de la base
    {
      const v = detectionView(bluey({ content_kind_override: "series", remote_kind: remote(), remote_state: "resolved" }), true);
      expect(v.source).toBe("override");
      expect(v.confidenceLabel).toBe("Exacte");
    }
  });
});

describe("detectionView — heuristique", () => {
  const v = detectionView(show(), true);
  it("pas de confiance ni d'œuvre, pas d'override, des raisons", () => {
    expect(v).toMatchObject({ source: "heuristic", sourceLabel: "Heuristique", confidenceLabel: null, work: null, overridden: false, typeLabel: "Série" });
    expect(v.reasons.length).toBeGreaterThan(0);
  });
});

describe("detectionView — détection désactivée / base injoignable", () => {
  it("detectionView — détection désactivée / base injoignable", () => {
    // désactivée : disabled, jamais « injoignable » même si le fichier l'est
    {
      const v = detectionView(show({ remote_state: "unreachable" }), false);
      expect(v).toMatchObject({ disabled: true, unreachable: false });
    }
    // injoignable (détection active) : unreachable, pas de confiance ni d'œuvre
    {
      const v = detectionView(bluey({ remote_state: "unreachable" }), true);
      expect(v).toMatchObject({ disabled: false, unreachable: true, confidenceLabel: null, work: null, source: "heuristic" });
    }
  });
});

describe("ligne d'info du menu", () => {
  it("ligne d'info du menu", () => {
    // base : « Détecté : Film d'animation · base TMDB » (film japonais)
    {
      const f = chihiro({ remote_kind: remote({ provider_id: 129, media_type: "movie", title: "Le Voyage de Chihiro", original_language: "ja", origin_country: [] }), remote_state: "resolved" });
      expect(detectionSummaryLine(f, true)).toBe("Détecté : Film d'animation · base TMDB");
    }
    // heuristique : « Détecté : Série · heuristique »
    {
      expect(detectionSummaryLine(show(), true)).toBe("Détecté : Série · heuristique");
    }
    // override manuel
    {
      expect(detectionSummaryLine(show({ content_kind_override: "anime" }), true)).toBe("Détecté : override manuel");
    }
    // base injoignable : « Détection : indisponible »
    {
      expect(detectionSummaryLine(show({ remote_state: "unreachable" }), true)).toBe("Détection : indisponible");
    }
    // détection désactivée : retombe sur l'heuristique (pas « indisponible »)
    {
      expect(detectionSummaryLine(show({ remote_state: "unreachable" }), false)).toBe("Détecté : Série · heuristique");
    }
  });
});

describe("outils", () => {
  it("outils", () => {
    // tmdbUrl : seulement avec un id entier positif et un type connu
    {
      expect(tmdbUrl({ provider_id: 5, media_type: "movie" })).toBe("https://www.themoviedb.org/movie/5");
      expect(tmdbUrl({ provider_id: null, media_type: "movie" })).toBeNull();
      expect(tmdbUrl({ provider_id: 0, media_type: "tv" })).toBeNull();
      expect(tmdbUrl({ provider_id: 1.5, media_type: "tv" })).toBeNull();
      expect(tmdbUrl({ provider_id: 5, media_type: null })).toBeNull();
    }
    // detectionMixSummary : sources mixtes, vide → null
    {
      expect(detectionMixSummary([], true)).toBeNull();
      const files = [
        bluey({ path: "a", remote_kind: remote(), remote_state: "resolved" }),
        bluey({ path: "b", remote_kind: remote(), remote_state: "resolved" }),
        show({ path: "c" }),
        show({ path: "d", content_kind_override: "movie" }),
        show({ path: "e", content_kind_override: "movie" }),
      ];
      expect(detectionMixSummary(files, true)).toBe("2 base TMDB · 1 heuristique · 2 forcés manuellement");
    }
    // refreshLabel : « (N) » dès 2 fichiers
    {
      expect(refreshLabel(0)).toBe("Actualiser les métadonnées");
      expect(refreshLabel(1)).toBe("Actualiser les métadonnées");
      expect(refreshLabel(3)).toBe("Actualiser les métadonnées (3)");
    }
    // refreshableFiles : applique la règle du store (prêts uniquement)
    {
      const files = [bluey({ path: "a" }), bluey({ path: "b", status: "queued" })];
      expect(refreshableFiles(files, (f) => f.status === "ready").map((f) => f.path)).toEqual(["a"]);
    }
  });
});

describe("requestView (suivi de la requête TMDB)", () => {
  const mk = (o: Partial<AppFile> = {}): AppFile => ({
    path: "C:\\TV\\Bluey - 12.mkv", filename: "Bluey - 12.mkv", size_mb: 1, duration_secs: 420, fps: 24, audio_langs: ["eng"], sub_langs: [],
    streams: [], status: "ready", output_name: "x", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
    cleaned: { title: "Bluey", season_episode: "E12", year: "2018" } as any, ...o,
  });
  const remote = (o: any = {}) => ({
    provider: "tmdb", provider_id: 82728, media_type: "tv", title: "Bluey", year: 2018, is_animation: true, original_language: "en",
    origin_country: ["AU"], confidence: "exact", from_cache: false, fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
  });
  it("requestView (suivi de la requête TMDB)", () => {
    // désactivée : aucune requête
    { expect(requestView(mk(), false, false).state).toBe("disabled"); }
    // en vol : « en attente », titre + année envoyés, jamais le chemin
    {
      const r = requestView(mk(), true, true);
      expect(r).toMatchObject({ state: "pending", sent: "« Bluey » · 2018", answer: null });
      expect(JSON.stringify(r)).not.toContain("C:\\");
    }
    // réponse : confiance, origine (TMDB / cache / périmé) et heure
    {
      expect(requestView(mk({ remote_kind: remote(), remote_state: "resolved" }), true, false).answer).toMatch(/^Exacte · depuis TMDB · à /);
      expect(requestView(mk({ remote_kind: remote({ from_cache: true }), remote_state: "resolved" }), true, false).answer).toContain("depuis le cache");
      expect(requestView(mk({ remote_kind: remote({ stale: true, from_cache: true }), remote_state: "resolved" }), true, false).answer).toContain("périmé");
      expect(requestView(mk({ remote_kind: remote({ confidence: "none" }), remote_state: "resolved" }), true, false).answer).toContain("Aucun résultat");
    }
    // injoignable / pas encore envoyée / titre inexploitable
    {
      expect(requestView(mk({ remote_state: "unreachable" }), true, false).state).toBe("unreachable");
      expect(requestView(mk(), true, false).state).toBe("idle");
      expect(requestView(mk({ path: "E03.mkv", cleaned: { title: "E03", season_episode: "", year: "" } as any }), true, false).state).toBe("no-title");
    }
  });
});

describe("détection forcée (interrupteur coupé)", () => {
  const mk = (o: Partial<AppFile> = {}): AppFile => ({
    path: "C:\\TV\\Bluey - 12.mkv", filename: "Bluey - 12.mkv", size_mb: 1, duration_secs: 420, fps: 24, audio_langs: ["eng"], sub_langs: [],
    streams: [], status: "ready", output_name: "x", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
    cleaned: { title: "Bluey", season_episode: "E12", year: "2018" } as any, ...o,
  });
  const verdict = {
    provider: "tmdb", provider_id: 82728, media_type: "tv", title: "Bluey", year: 2018, is_animation: true, original_language: "en",
    origin_country: ["AU"], confidence: "exact", from_cache: false, fetched_at: "2026-10-25T09:30:00Z", stale: false,
  } as any;
  it("détection forcée (interrupteur coupé)", () => {
    // libellé du bouton : un fichier / la sélection
    {
      expect(detectLabel(1)).toBe("Détecter ce fichier");
      expect(detectLabel(4)).toBe("Détecter la sélection (4)");
    }
    // requête en vol sur détection coupée : « en attente » (et non « désactivée »)
    {
      expect(requestView(mk(), false, true).state).toBe("pending");
    }
    // verdict forcé conservé : la réponse reste visible, étiquetée « détection forcée »
    {
      const r = requestView(mk({ remote_kind: verdict, remote_state: "resolved" }), false, false);
      expect(r).toMatchObject({ state: "answered", statusLabel: "Réponse reçue (détection forcée)" });
      expect(r.answer).toMatch(/^Exacte · depuis TMDB/);
    }
    // le type suit le verdict forcé (base exacte) même détection coupée
    {
      expect(detectionView(mk({ remote_kind: verdict, remote_state: "resolved" }), false)).toMatchObject({ source: "remote", typeLabel: "Série d'animation" });
    }
  });
});

describe("tmdbSearchUrl", () => {
  it("cherche le titre extrait et l'année, dans le bon type", async () => {
    const { tmdbSearchQuery, tmdbSearchUrl } = await import("../detectionView");
    const f = show({ cleaned: { title: "Show", season_episode: "S01E03", year: "2019" } as any });
    expect(tmdbSearchQuery(f)).toBe("Show 2019");
    expect(tmdbSearchUrl(f, "tv")).toBe("https://www.themoviedb.org/search/tv?query=Show%202019");
  });
  it("sans titre exploitable : le nom du fichier sans extension", async () => {
    const { tmdbSearchQuery } = await import("../detectionView");
    const f = show({ path: "X.mkv", filename: "Some_Movie.2020.1080p.mkv", cleaned: { title: "", year: "" } as any });
    expect(tmdbSearchQuery(f)).toBe("Some Movie 2020 1080p");
  });
});
