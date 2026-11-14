import { describe, it, expect } from "vitest";
import { detectProfileKey, displayKind, profileKeyOf, PROFILE_LABELS } from "../encoding/contentProfiles";
import { detectAudioContentKind, defaultAudioRules, pickDefaultAudio } from "../encoding/defaultAudio";
import { resolveDetection } from "../files/resolveDetection";
import { applySeFormat, DEFAULT_TEMPLATES, detectMediaKind, isAnimeFile } from "../naming";
import { detectionView } from "#lib/inspector/detectionView";
import { overridesFromProfileKey } from "#lib/inspector/profileOverrides";
import type { KindInput } from "../files/mediaKind";
import type { AppFile, RemoteKindResult } from "../types";

const MIN = 60;

const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 1, media_type: "movie", title: "x", year: null, is_animation: true,
  original_language: "ja", origin_country: ["JP"], confidence: "exact", from_cache: false,
  fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
});
const JP = { original_language: "ja", origin_country: ["JP"] };
const US = { original_language: "en", origin_country: ["US"] };

// ── Jeux d'essai ──────────────────────────────────────────────────────────────

/** Ghibli : film japonais (heuristique : titre connu + piste jpn en tête, année dans le nom, 2 h). */
const ghibliVO = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["jpn", "fre"], filename: "Le.Voyage.de.Chihiro.2001.MULTi.1080p.mkv",
  path: "C:\\Films\\Le.Voyage.de.Chihiro.2001.MULTi.1080p.mkv", duration_secs: 125 * MIN,
  cleaned: { title: "Le Voyage de Chihiro", season_episode: "", year: "2001" }, ...extra,
});
/** Ghibli en VF seule : seule la base peut dire « animé ». */
const ghibliVF = (extra: Partial<KindInput> = {}): KindInput =>
  ghibliVO({ audio_langs: ["fre"], remote_kind: remote({ ...JP, title: "Spirited Away", year: 2001 }), remote_state: "resolved", ...extra });
/** JJK : épisode d'un animé japonais. */
const jjk = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["jpn", "fre"], filename: "Jujutsu.Kaisen.S02E05.1080p.mkv", path: "C:\\Anime\\Jujutsu.Kaisen.S02E05.1080p.mkv",
  duration_secs: 24 * MIN, cleaned: { title: "Jujutsu Kaisen", season_episode: "S02E05", year: "" }, ...extra,
});
/** Toy Story : film d'animation américain, base exacte. */
const toyStory = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["eng", "fre"], filename: "Toy.Story.1995.MULTi.1080p.mkv", path: "C:\\Films\\Toy.Story.1995.MULTi.1080p.mkv",
  duration_secs: 81 * MIN, cleaned: { title: "Toy Story", season_episode: "", year: "1995" },
  remote_kind: remote({ ...US, title: "Toy Story", year: 1995 }), remote_state: "resolved", ...extra,
});
/** Bluey : série d'animation australienne, base exacte (« tv »). */
const bluey = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["eng"], filename: "Bluey.S01E12.mkv", path: "C:\\TV\\Bluey\\Bluey.S01E12.mkv", duration_secs: 7 * MIN,
  cleaned: { title: "Bluey", season_episode: "S01E12", year: "" },
  remote_kind: remote({ media_type: "tv", original_language: "en", origin_country: ["AU"], title: "Bluey", year: 2018 }),
  remote_state: "resolved", ...extra,
});
/** Oppenheimer : film en prise de vue réelle. */
const oppenheimer = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["eng", "fre"], filename: "Oppenheimer.2023.MULTi.2160p.mkv", path: "C:\\Films\\Oppenheimer.2023.MULTi.2160p.mkv",
  duration_secs: 180 * MIN, cleaned: { title: "Oppenheimer", season_episode: "", year: "2023" },
  remote_kind: remote({ ...US, is_animation: false, title: "Oppenheimer", year: 2023 }), remote_state: "resolved", ...extra,
});

describe("profileKeyOf / displayKind (pures)", () => {
  it("profileKeyOf / displayKind (pures)", () => {
    for (const [kind, episode, animation, key, label] of [
    ["anime", true, false, "anime", "Animé"],
    ["anime", false, false, "animation_movie", "Film d'animation"],
    ["movie", false, true, "animation_movie", "Film d'animation"],
    ["series", true, true, "animation_series", "Série d'animation"],
    ["movie", false, false, "movie", "Film"],
    ["series", true, false, "series", "Série"],
  ] as const) {
      expect(profileKeyOf(kind, episode, animation)).toBe(key);
      expect(displayKind(kind, episode, animation)).toBe(label);
      expect(label).toBe(PROFILE_LABELS[key]);
    }
  });
});

describe("film d'animation japonais → préréglage « Film d'animation », audio et nommage inchangés", () => {
  it("film d'animation japonais → préréglage « Film d'animation », audio et nommage inchangés", () => {
    // Ghibli VO + multi : kind anime, profil animation_movie, libellé « Film d'animation »
    {
      const f = ghibliVO();
      expect(resolveDetection(f).kind).toBe("anime");
      expect(detectProfileKey(f)).toBe("animation_movie");
      expect(PROFILE_LABELS[detectProfileKey(f)]).toBe("Film d'animation");
    }
    // Ghibli VF seule (base : movie, ja) : kind anime, profil animation_movie
    {
      const f = ghibliVF();
      expect(resolveDetection(f)).toMatchObject({ kind: "anime", source: "remote" });
      expect(detectProfileKey(f)).toBe("animation_movie");
    }
    // Inspector : libellé « Film d'animation » pour le film japonais
    {
      const f = { ...ghibliVF(), status: "ready", output_name: "x", output_ext: ".mkv", streams: [], sub_langs: [], external_subs: [], size_mb: 1, fps: 24, sub_extract_status: "none" } as unknown as AppFile;
      expect(detectionView(f, true).typeLabel).toBe("Film d'animation");
    }
    // audio : Ghibli VO + multi → piste JPN par défaut (comportement inchangé)
    {
      const f = ghibliVO();
      expect(detectAudioContentKind(f)).toBe("anime");
      const tracks = f.audio_langs.map((lang) => ({ lang }));
      const choice = pickDefaultAudio(tracks, { kind: detectAudioContentKind(f), subs: [] }, defaultAudioRules());
      expect(choice.index).toBe(0);
      expect(tracks[choice.index!].lang).toBe("jpn");
    }
    // audio : Ghibli VF seule → piste FRE, avec ou sans le changement de profil
    {
      const f = ghibliVF();
      expect(detectAudioContentKind(f)).toBe("anime");
      const tracks = f.audio_langs.map((lang) => ({ lang }));
      const choice = pickDefaultAudio(tracks, { kind: "anime", subs: [] }, defaultAudioRules());
      expect(tracks[choice.index!].lang).toBe("fre");
    }
    // l'audio lit `kind`, pas le profil : il ne change pas quand le profil bascule
    {
      const f = ghibliVO();
      expect(detectProfileKey(f)).not.toBe("anime");
      expect(detectAudioContentKind(f)).toBe(resolveDetection(f).kind);
    }
    // nommage : Ghibli (kind anime, sans S/E) → template film, « Le Voyage de Chihiro (2001) », pas de S01E01
    {
      const cleaned = {
        title: "Le Voyage de Chihiro", year: "2001", season_episode: "", edition: "", resolution: "1080p",
        source: "BluRay", hdr: "", provider: "", audio_tags: "", suggested: "",
      };
      const f = { ...ghibliVO({ cleaned }), output_name: "Le Voyage de Chihiro", status: "ready" } as unknown as AppFile;
      expect(isAnimeFile(f)).toBe(true);
      expect(detectMediaKind(f.cleaned, isAnimeFile(f))).toBe("movie");
      const name = applySeFormat(f, "S01E01", undefined, "", {}, { enabled: true, templates: { ...DEFAULT_TEMPLATES } });
      expect(name).toContain("Le Voyage de Chihiro (2001)");
      expect(name).not.toMatch(/S\d{2}E\d{2}/);
    }
  });
});

describe("autres types", () => {
  it("autres types", () => {
    // JJK (animé, épisode) → profil anime, libellé « Animé », audio JPN
    {
      const f = jjk();
      expect(resolveDetection(f).kind).toBe("anime");
      expect(detectProfileKey(f)).toBe("anime");
      expect(PROFILE_LABELS[detectProfileKey(f)]).toBe("Animé");
      const tracks = f.audio_langs.map((lang) => ({ lang }));
      const choice = pickDefaultAudio(tracks, { kind: detectAudioContentKind(f), subs: [] }, defaultAudioRules());
      expect(tracks[choice.index!].lang).toBe("jpn");
    }
    // animé reconnu par la base comme série (tv), sans marqueur d'épisode → profil anime
    {
      const f = jjk({
        filename: "One.Piece.1080.mkv", path: "C:\\Anime\\One.Piece.1080.mkv", cleaned: { title: "One Piece", season_episode: "", year: "" },
        remote_kind: remote({ ...JP, media_type: "tv", title: "One Piece", year: 1999 }), remote_state: "resolved",
      });
      expect(resolveDetection(f).kind).toBe("anime");
      expect(detectProfileKey(f)).toBe("anime");
    }
    // Toy Story (film d'animation US) → animation_movie, audio ENG
    {
      const f = toyStory();
      expect(resolveDetection(f)).toMatchObject({ kind: "movie", animation: true });
      expect(detectProfileKey(f)).toBe("animation_movie");
      expect(PROFILE_LABELS[detectProfileKey(f)]).toBe("Film d'animation");
      const tracks = f.audio_langs.map((lang) => ({ lang }));
      const choice = pickDefaultAudio(tracks, { kind: detectAudioContentKind(f), subs: [] }, defaultAudioRules());
      expect(tracks[choice.index!].lang).toBe("eng");
    }
    // Bluey (série d'animation US/AU) → animation_series
    {
      const f = bluey();
      expect(resolveDetection(f)).toMatchObject({ kind: "series", animation: true });
      expect(detectProfileKey(f)).toBe("animation_series");
      expect(PROFILE_LABELS[detectProfileKey(f)]).toBe("Série d'animation");
    }
    // Oppenheimer (film live) → movie, libellé « Film »
    {
      const f = oppenheimer();
      expect(detectProfileKey(f)).toBe("movie");
      expect(PROFILE_LABELS[detectProfileKey(f)]).toBe("Film");
    }
  });
});

describe("corrections manuelles", () => {
  it("corrections manuelles", () => {
    // Ghibli forcé « Film d'animation » (movie + animation) → animation_movie
    {
      const f = ghibliVO({ ...overridesFromProfileKey("animation_movie") });
      expect(detectProfileKey(f)).toBe("animation_movie");
      expect(PROFILE_LABELS[detectProfileKey(f)]).toBe("Film d'animation");
    }
    // Ghibli forcé « Animé » : l'utilisateur garde le profil Animé
    {
      const f = ghibliVO({ ...overridesFromProfileKey("anime") });
      expect(detectProfileKey(f)).toBe("anime");
      expect(PROFILE_LABELS[detectProfileKey(f)]).toBe("Animé");
    }
    // Ghibli VF + base exacte, forcé « Animé » : l'override l'emporte sur media_type=movie
    {
      const f = ghibliVF({ content_kind_override: "anime" });
      expect(detectProfileKey(f)).toBe("anime");
    }
    // Ghibli forcé « Film » → movie (animation écartée)
    {
      const f = ghibliVO({ ...overridesFromProfileKey("movie") });
      expect(detectProfileKey(f)).toBe("movie");
    }
  });
});
