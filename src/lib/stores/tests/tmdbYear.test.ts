import { describe, it, expect } from "vitest";
import { withTmdbYear } from "../tmdbNaming";
import { applySeFormat } from "../naming";
import { computeFileOutputName } from "../files/outputName";
import { prefs } from "../prefs/prefs.store.svelte";
import { createPrefsState } from "../prefs/prefsState.svelte";
import { applyLoadedPrefs, snapshotPrefs } from "../prefs/serialization.svelte";
import type { AppFile, CleanedName, RemoteConfidence, RemoteKindResult, StreamInfo } from "../types";

// Nom source sans année : celle de la fiche TMDB (exacte ou proche) complète le tag `{year}`,
// quel que soit le réglage « Source du titre » ; le titre reste celui du fichier.

function cleaned(overrides: Partial<CleanedName> = {}): CleanedName {
  return {
    title: "Ma Serie", year: "", season_episode: "S01E01", edition: "", resolution: "1080p",
    source: "", hdr: "", provider: "", audio_tags: "", suggested: "", ...overrides,
  };
}

function remote(confidence: RemoteConfidence, overrides: Partial<RemoteKindResult> = {}): RemoteKindResult {
  return {
    provider: "tmdb", provider_id: 42, media_type: "tv", title: "My Series (TMDB)", year: 2019,
    is_animation: false, original_language: "en", origin_country: ["US"], confidence,
    from_cache: false, fetched_at: null, stale: false, ...overrides,
  } as RemoteKindResult;
}

const streams: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "h264", language: "und", width: 1920, height: 1080 },
  { index: 1, codec_type: "audio", codec_name: "aac", language: "fre" },
];

describe("withTmdbYear", () => {
  it("complète l'année vide avec une fiche exacte ou proche", () => {
    expect(withTmdbYear(cleaned(), remote("exact"), "resolved").year).toBe("2019");
    expect(withTmdbYear(cleaned(), remote("close"), "resolved").year).toBe("2019");
  });

  it("ignore les fiches ambiguës, sans résultat, la base injoignable ou l'absence de verdict", () => {
    const c = cleaned();
    expect(withTmdbYear(c, remote("ambiguous"), "resolved")).toBe(c);
    expect(withTmdbYear(c, remote("none", { year: null }), "resolved")).toBe(c);
    expect(withTmdbYear(c, remote("exact"), "unreachable")).toBe(c);
    expect(withTmdbYear(c, null, null)).toBe(c);
    expect(withTmdbYear(c, remote("exact", { year: null }), "resolved")).toBe(c);
  });

  it("ne remplace jamais une année tirée du nom source", () => {
    const c = cleaned({ year: "2004" });
    expect(withTmdbYear(c, remote("exact"), "resolved")).toBe(c);
  });

  it("ne touche pas au titre", () => {
    expect(withTmdbYear(cleaned(), remote("exact"), "resolved").title).toBe("Ma Serie");
  });
});

describe("computeFileOutputName : année TMDB", () => {
  const base = { selAudio: new Set(["fre"]), selSubs: new Set<string>(), streams };
  const p = (overrides: Partial<typeof prefs> = {}) => ({ ...prefs, settingsFor: prefs.settingsFor, titleSource: "file" as const, ...overrides });

  it("ajoute l'année (titre du fichier conservé) avec le réglage « Nom du fichier »", () => {
    const name = computeFileOutputName(p(), { ...base, cleaned: cleaned(), remote: remote("exact"), remoteState: "resolved" });
    expect(name).toMatch(/^Ma Serie \(2019\) S01E01/);
  });

  it("rien avec une fiche ambiguë", () => {
    const name = computeFileOutputName(p(), { ...base, cleaned: cleaned(), remote: remote("ambiguous"), remoteState: "resolved" });
    expect(name).not.toMatch(/2019/);
  });

  it("pas de doublon ni de remplacement si le nom source a déjà une année", () => {
    const name = computeFileOutputName(p(), { ...base, cleaned: cleaned({ year: "2004" }), remote: remote("exact"), remoteState: "resolved" });
    expect(name).toMatch(/\(2004\)/);
    expect(name).not.toMatch(/2019/);
  });

  it("rien si l'option « Année TMDB si absente » est coupée", () => {
    const name = computeFileOutputName(p({ tmdbYearFallback: false }), { ...base, cleaned: cleaned(), remote: remote("exact"), remoteState: "resolved" });
    expect(name).toMatch(/^Ma Serie S01E01/);
  });

  it("rien si le gabarit n'a pas de bloc « Année »", () => {
    const name = computeFileOutputName(p({ namingTemplates: { movie: "{title}", series: "{title} {se}", anime: "{title} {se}" } }), { ...base, cleaned: cleaned(), remote: remote("exact"), remoteState: "resolved" });
    expect(name).not.toMatch(/2019/);
  });
});

describe("applySeFormat (aperçus) : même repli", () => {
  const file = (r: RemoteKindResult) => ({
    output_name: "", filename: "Ma Serie S01E01.mkv", path: "Ma Serie S01E01.mkv", audio_langs: ["fre"], sub_langs: [],
    duration_secs: 2600, streams, cleaned: cleaned(), remote_kind: r, remote_state: "resolved",
  }) as unknown as AppFile;

  it("l'aperçu montre l'année d'une fiche exacte, pas celle d'une fiche ambiguë", () => {
    expect(applySeFormat(file(remote("exact")), "S01E01")).toMatch(/\(2019\)/);
    expect(applySeFormat(file(remote("ambiguous")), "S01E01")).not.toMatch(/2019/);
  });

  it("l'aperçu suit l'option coupée", () => {
    expect(applySeFormat(file(remote("exact")), "S01E01", "", { tmdbYearFallback: false })).not.toMatch(/2019/);
  });
});

describe("réglage tmdbYearFallback", () => {
  it("activé par défaut, enregistré puis relu", () => {
    const st = createPrefsState();
    expect(st.tmdbYearFallback).toBe(true);
    st.tmdbYearFallback = false;
    const snap = snapshotPrefs(st);
    expect(snap.tmdb_year_fallback).toBe(false);
    const back = createPrefsState();
    applyLoadedPrefs(back, snap as Parameters<typeof applyLoadedPrefs>[1]);
    expect(back.tmdbYearFallback).toBe(false);
  });

  it("ancien fichier de réglages sans le champ : reste activé", () => {
    const st = createPrefsState();
    applyLoadedPrefs(st, {} as Parameters<typeof applyLoadedPrefs>[1]);
    expect(st.tmdbYearFallback).toBe(true);
  });
});
