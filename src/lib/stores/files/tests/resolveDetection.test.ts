import { describe, it, expect } from "vitest";
import { resolveDetection, detectContentKind, isAnimationContent, isAnimeContent } from "../resolveDetection";
import { detectProfileKey } from "../../encoding/contentProfiles";
import { detectAudioContentKind } from "../../encoding/defaultAudio";
import { buildEncodeJob } from "../../encoding/jobBuilder";
import { isAnimeFile } from "../../naming";
import { reapplyAuto } from "../presetAssign";
import type { KindInput } from "../mediaKind";
import type { AppFile, RemoteKindResult } from "../../types";

const MIN = 60;

function remote(o: Partial<RemoteKindResult> = {}): RemoteKindResult {
  return {
    provider: "tmdb", provider_id: 1, media_type: "tv", title: "Bluey", year: 2018, is_animation: true,
    original_language: "en", origin_country: ["AU"], confidence: "exact", from_cache: false,
    fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
  };
}
const exact = (o: Partial<RemoteKindResult> = {}) => remote({ confidence: "exact", ...o });
const close = (o: Partial<RemoteKindResult> = {}) => remote({ confidence: "close", ...o });
const JP = { original_language: "ja", origin_country: ["JP"] };

// ── Jeux d'essai ──────────────────────────────────────────────────────────────

/** « Bluey - 12 » : série d'animation occidentale, épisode sans saison (heuristique phase 1 → Animé). */
const bluey = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["eng"], filename: "Bluey - 12.mkv", path: "C:\\TV\\Bluey\\Bluey - 12.mkv",
  duration_secs: 7 * MIN, cleaned: { title: "Bluey", season_episode: "E12", year: "" }, ...extra,
});
/** Film Ghibli en VF seule : l'heuristique ne peut pas dire « animé » (cas D). */
const chihiro = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["fre"], filename: "Le.Voyage.de.Chihiro.2001.MULTi.1080p.mkv",
  path: "C:\\Films\\Le.Voyage.de.Chihiro.2001.MULTi.1080p.mkv", duration_secs: 125 * MIN,
  cleaned: { title: "Le Voyage de Chihiro", season_episode: "", year: "2001" }, ...extra,
});
/** Drama live japonais : jpn en première piste, sans anglais → score animé 4 (limite connue de la phase 1). */
const drama = (extra: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["jpn", "fre"], filename: "Hanzawa.S01E03.1080p.mkv", path: "C:\\TV\\Hanzawa.S01E03.1080p.mkv",
  cleaned: { title: "Hanzawa", season_episode: "S01E03", year: "" }, ...extra,
});

describe("resolveDetection — heuristique seule (comportement de la phase 1)", () => {
  it("resolveDetection — heuristique seule (comportement de la phase 1)", () => {
    // sans verdict : Bluey - 12 reste Animé (D3), Ghibli VF reste Film d'animation
    {
      const b = resolveDetection(bluey());
      expect(b).toMatchObject({ kind: "anime", animation: true, source: "heuristic", confidence: null });
      expect(detectProfileKey(bluey())).toBe("anime");
      const c = resolveDetection(chihiro());
      expect(c).toMatchObject({ kind: "movie", animation: true, source: "heuristic" });
      expect(detectProfileKey(chihiro())).toBe("animation_movie");
    }
    // reasons : les indices de l'heuristique sont listés
    {
      const r = resolveDetection(bluey()).reasons.join("\n");
      expect(r).toContain("épisode sans saison");
      expect(r).toContain("score animé");
      expect(r).toContain("score animation");
    }
    // enveloppes minces = résolveur
    {
      for (const f of [bluey(), chihiro(), drama(), bluey({ remote_kind: exact() })]) {
        const d = resolveDetection(f);
        expect(detectContentKind(f)).toBe(d.kind);
        expect(isAnimationContent(f)).toBe(d.animation);
        expect(isAnimeContent(f)).toBe(d.kind === "anime");
        expect(detectAudioContentKind(f)).toBe(d.kind);
        expect(isAnimeFile(f as Parameters<typeof isAnimeFile>[0])).toBe(d.kind === "anime");
      }
    }
  });
});

describe("resolveDetection — priorité override > exacte > proche > heuristique", () => {
  // Un même fichier (Bluey), quatre niveaux de décision : le type et la source changent d'un cran à l'autre.
  it("resolveDetection — priorité override > exacte > proche > heuristique", () => {
    // 1. override : gagne contre une base exacte
    {
      const d = resolveDetection(bluey({ remote_kind: exact(), content_kind_override: "movie", animation_override: false }));
      expect(d).toMatchObject({ kind: "movie", animation: false, source: "override", confidence: "exact" });
    }
    // 2. base exacte : gagne contre l'heuristique (Animé → série d'animation)
    {
      const d = resolveDetection(bluey({ remote_kind: exact() }));
      expect(d).toMatchObject({ kind: "series", animation: true, source: "remote", confidence: "exact" });
      expect(detectProfileKey(bluey({ remote_kind: exact() }))).toBe("animation_series");
    }
    // 3. base proche : pèse ±4, ne décide pas seule (source remote, fusionnée)
    {
      // Dossier « Animation » (+4) − base proche « pas d'animation » (4) = 0 < 3
      const f: KindInput = { audio_langs: ["fre"], filename: "Film.mkv", path: "C:\\Films\\Animation\\Film.mkv", cleaned: { title: "Film", season_episode: "", year: "2010" } };
      expect(resolveDetection(f)).toMatchObject({ animation: true, source: "heuristic" });
      expect(resolveDetection({ ...f, remote_kind: close({ is_animation: false }) })).toMatchObject({ animation: false, source: "remote", confidence: "close" });
    }
    // 4. heuristique : base absente, ambiguë ou sans correspondance
    {
      for (const r of [undefined, remote({ confidence: "ambiguous" }), remote({ confidence: "none", is_animation: false, title: "" })]) {
        const d = resolveDetection(bluey(r ? { remote_kind: r } : {}));
        expect(d).toMatchObject({ kind: "anime", animation: true, source: "heuristic" });
      }
      expect(resolveDetection(bluey({ remote_kind: remote({ confidence: "ambiguous" }) })).confidence).toBe("ambiguous");
      expect(resolveDetection(bluey({ remote_kind: remote({ confidence: "ambiguous" }) })).reasons.join("\n")).toContain("ignoré");
    }
    // un override ne masque qu'un des deux champs : l'autre suit la base
    {
      const d = resolveDetection(chihiro({ remote_kind: exact(JP), animation_override: false }));
      expect(d).toMatchObject({ kind: "anime", animation: false, source: "override" });
    }
  });
});

describe("resolveDetection — base exacte", () => {
  it("resolveDetection — base exacte", () => {
    // non japonaise (Bluey, sans saison) → série d'animation, jamais Animé
    {
      const d = resolveDetection(bluey({ remote_kind: exact() }));
      expect(d.kind).toBe("series");
      expect(d.animation).toBe(true);
    }
    // animation non japonaise sans épisode (Disney) → film d'animation
    {
      const f = chihiro({ remote_kind: exact({ title: "Le Roi Lion", media_type: "movie", original_language: "en", origin_country: ["US"] }) });
      expect(resolveDetection(f)).toMatchObject({ kind: "movie", animation: true });
      expect(detectProfileKey(f)).toBe("animation_movie");
    }
    // animation asiatique non japonaise (donghua, manhwa) → Animation, pas Animé (Q2)
    {
      for (const lang of ["zh", "ko"]) {
        const f = bluey({ remote_kind: exact({ original_language: lang, origin_country: [lang === "zh" ? "CN" : "KR"] }), audio_langs: ["fre"] });
        expect(detectProfileKey(f)).toBe("animation_series");
      }
    }
    // japonaise + pas de piste jpn (Ghibli VF) → kind anime (audio, nommage), profil « animation_movie »
    {
      const f = chihiro({ remote_kind: exact({ ...JP, media_type: "movie", title: "Spirited Away", year: 2001 }) });
      expect(f.audio_langs).not.toContain("jpn");
      const d = resolveDetection(f);
      expect(d).toMatchObject({ kind: "anime", animation: true, source: "remote", confidence: "exact" });
      expect(detectProfileKey(f)).toBe("animation_movie");
      expect(d.reasons.join("\n")).toContain("sans piste japonaise");
    }
    // japonaise : langue d'origine absente → pays d'origine JP
    {
      const f = chihiro({ remote_kind: exact({ original_language: null, origin_country: ["JP"] }) });
      expect(resolveDetection(f).kind).toBe("anime");
    }
    // langue ET pays inconnus : animé non prouvé → pas Animé
    {
      const f = chihiro({ remote_kind: exact({ original_language: null, origin_country: [] }) });
      expect(resolveDetection(f)).toMatchObject({ kind: "movie", animation: true });
    }
    // japonaise + animation_override: true → l'override gagne (source override)
    {
      const f = chihiro({ remote_kind: exact(JP), animation_override: true });
      expect(resolveDetection(f)).toMatchObject({ kind: "anime", animation: true, source: "override" });
    }
    // japonaise + type forcé « film » → l'override de type gagne, animation de la base conservée
    {
      const f = chihiro({ remote_kind: exact(JP), content_kind_override: "movie" });
      expect(resolveDetection(f)).toMatchObject({ kind: "movie", animation: true, source: "override" });
      expect(detectProfileKey(f)).toBe("animation_movie");
    }
    // veto drama live JP : piste jpn + base « pas d'animation » exacte → série, jamais Animé
    {
      expect(resolveDetection(drama())).toMatchObject({ kind: "anime", source: "heuristic" });   // limite phase 1
      const f = drama({ remote_kind: exact({ title: "Hanzawa Naoki", is_animation: false, ...JP }) });
      const d = resolveDetection(f);
      expect(d).toMatchObject({ kind: "series", animation: false, source: "remote" });
      expect(d.reasons.join("\n")).toContain("piste japonaise ignorée");
      expect(detectProfileKey(f)).toBe("series");
      // Film live japonais (pas de marqueur d'épisode) → film
      expect(resolveDetection(drama({ cleaned: { title: "Departures", season_episode: "", year: "2008" }, remote_kind: exact({ is_animation: false, ...JP }) })).kind).toBe("movie");
    }
    // base exacte « pas d'animation » écarte aussi un indice d'animation de l'heuristique
    {
      const f = chihiro({ path: "C:\\Films\\Animation\\x.mkv", remote_kind: exact({ is_animation: false, original_language: "fr", origin_country: ["FR"] }) });
      expect(resolveDetection(f)).toMatchObject({ kind: "movie", animation: false, source: "remote" });
    }
  });
});

describe("resolveDetection — base proche (±4)", () => {
  const strongFolder = (extra: Partial<KindInput> = {}): KindInput => ({
    audio_langs: ["fre"], filename: "Film.mkv", path: "C:\\Films\\Animation\\Film.mkv",
    cleaned: { title: "Film", season_episode: "", year: "2010" }, ...extra,
  });
  it("resolveDetection — base proche (±4)", () => {
    // un seul indice fort (dossier « Animation », +4) + base proche « pas d'animation » → l'indice est annulé
    {
      expect(resolveDetection(strongFolder({ remote_kind: close({ is_animation: false }) })).animation).toBe(false);
    }
    // deux indices (dossier +4, mot-clé +3) + base proche « pas d'animation » → l'animation reste (7 − 4 = 3 = seuil)
    {
      const f = strongFolder({ filename: "Film.Animation.mkv", remote_kind: close({ is_animation: false }) });
      expect(resolveDetection(f).animation).toBe(true);
    }
    // base proche « animation » : +4 fait passer un indice faible (studio +2) au-dessus du seuil
    {
      const weak: KindInput = { audio_langs: ["fre"], filename: "Pixar.Film.mkv", path: "C:\\x\\Pixar.Film.mkv", cleaned: { title: "Film", season_episode: "", year: "2010" } };
      expect(resolveDetection(weak).animation).toBe(false);
      expect(resolveDetection({ ...weak, remote_kind: close() })).toMatchObject({ animation: true, source: "remote" });
    }
    // garde-fou Animé : drama live JP (score 4) + base proche « pas d'animation » → série
    {
      expect(resolveDetection(drama({ remote_kind: close({ is_animation: false, ...JP }) }))).toMatchObject({ kind: "series", source: "remote" });
    }
    // garde-fou Animé : −4 sur le score animé si la base proche contredit (5 − 4 < 3), sans effet si elle est japonaise
    {
      // épisode sans saison (+3) + groupe de fansub (+2) = 5, sans piste japonaise
      const fansub: KindInput = { audio_langs: ["fre", "eng"], filename: "[SubsPlease] Show - 12.mkv", cleaned: { title: "Show", season_episode: "E12", year: "" } };
      expect(resolveDetection(fansub).kind).toBe("anime");
      const us = resolveDetection({ ...fansub, remote_kind: close({ original_language: "en", origin_country: ["US"] }) });
      expect(us).toMatchObject({ kind: "series", source: "remote" });
      expect(us.reasons.join("\n")).toContain("-4 base (proche)");
      expect(resolveDetection({ ...fansub, remote_kind: close(JP) }).kind).toBe("anime");
    }
    // garde-fou Animé : un animé très fortement indiqué (8 − 4 ≥ 3) survit à une base proche non japonaise
    {
      const strong: KindInput = { audio_langs: ["jpn", "eng"], filename: "[SubsPlease] Show - 12.mkv", cleaned: { title: "Show", season_episode: "E12", year: "" } };
      expect(resolveDetection({ ...strong, remote_kind: close({ original_language: "en", origin_country: ["US"] }) }).kind).toBe("anime");
    }
    // une base proche n'ajoute JAMAIS de points « animé » : Ghibli VF + proche JP → film d'animation, pas Animé
    {
      const d = resolveDetection(chihiro({ remote_kind: close(JP) }));
      expect(d).toMatchObject({ kind: "movie", animation: true });
      expect(detectProfileKey(chihiro({ remote_kind: close(JP) }))).toBe("animation_movie");
    }
  });
});

describe("resolveDetection — base injoignable", () => {
  it("resolveDetection — base injoignable", () => {
    // remote_state « unreachable » : heuristique conservée, source heuristic, confidence null
    {
      const d = resolveDetection(bluey({ remote_state: "unreachable" }));
      expect(d).toMatchObject({ kind: "anime", animation: true, source: "heuristic", confidence: null });
      expect(d.reasons.join("\n")).toContain("base injoignable");
    }
    // un verdict stocké est ignoré si la base est déclarée injoignable
    {
      const d = resolveDetection(bluey({ remote_kind: exact(), remote_state: "unreachable" }));
      expect(d).toMatchObject({ kind: "anime", source: "heuristic", confidence: null });
    }
    // remote_state « resolved » avec verdict : pris en compte
    {
      expect(resolveDetection(bluey({ remote_kind: exact(), remote_state: "resolved" })).source).toBe("remote");
    }
  });
});

describe("wiring — job.media_kind", () => {
  const file = (o: Partial<AppFile>): AppFile => ({
    path: "C:\\v\\a.mkv", filename: "a.mkv", size_mb: 1, duration_secs: 60, fps: 24, audio_langs: ["fre"], sub_langs: [],
    streams: [], status: "ready", output_name: "a", output_ext: ".mkv", sub_extract_status: "none", external_subs: [], ...o,
  });
  const job = (f: AppFile) => buildEncodeJob({
    file: f, jobId: "j", outputDir: "D:\\out",
    eff: { crf: 20, container: "mkv", audioCodecRules: {}, defaultAudioRules: { rules: [], ifNone: "first" } } as any,
    subtitleCodecRules: {} as any,
    selections: { audioLangs: [], subLangs: [], audioOverrides: {}, subOverrides: {}, trackEdits: undefined },
    global: {} as any,
  }).media_kind;
  it("vient du résolveur : Animé sans piste jpn (base), série pour un drama live JP (base)", () => {
    expect(job(file({ ...chihiro() as any, remote_kind: exact(JP) }))).toBe("anime");
    expect(job(file({ ...drama() as any, remote_kind: exact({ is_animation: false, ...JP }) }))).toBe("series");
    expect(job(file({ ...bluey() as any }))).toBe("anime");   // sans base : phase 1
  });
});

// ── reapplyAuto : garde-fous ──────────────────────────────────────────────────

describe("reapplyAuto — garde-fous du recalcul", () => {
  const auto = (_s: unknown, kind: string | null) =>
    kind === "anime" ? "p-anime" : kind === "animation_series" ? "p-anim-s" : null;
  const nameFor = (f: AppFile) => `NOM[${f.preset_id ?? "-"}]`;
  const base = (o: Partial<AppFile> = {}): AppFile => ({
    path: "C:\\TV\\Bluey\\Bluey - 12.mkv", filename: "Bluey - 12.mkv", size_mb: 1, duration_secs: 7 * MIN, fps: 24,
    audio_langs: ["eng"], sub_langs: [], streams: [{ index: 0, codec_type: "audio", codec_name: "aac", language: "eng" }] as any,
    status: "ready", output_name: "Bluey calculé", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
    cleaned: { title: "Bluey", season_episode: "E12", year: "" } as any, remote_kind: exact(), ...o,
  });

  it("reapplyAuto — garde-fous du recalcul", () => {
    // verdict « série d'animation » : préréglage et nom recalculés (fichier prêt, préréglage auto ou absent)
    {
      const r = reapplyAuto([base()], auto, { nameFor });
      expect(r.files[0]).toMatchObject({ preset_id: "p-anim-s", preset_auto: true, output_name: "NOM[p-anim-s]" });
      expect(r).toMatchObject({ changed: 1, namesChanged: 1, changedPaths: [base().path] });
    }
    // ne touche pas un fichier en file / en cours / terminé
    {
      for (const status of ["queued", "encoding", "done"] as const) {
        const f = base({ status });
        const r = reapplyAuto([f], auto, { nameFor });
        expect(r.files[0]).toBe(f);
        expect(r.changed).toBe(0);
      }
    }
    // ne touche pas un préréglage manuel (preset_id sans preset_auto)
    {
      const f = base({ preset_id: "mon-preset" });
      const r = reapplyAuto([f], auto, { nameFor });
      expect(r.files[0]).toBe(f);
      expect(r.files[0].output_name).toBe("Bluey calculé");
    }
    // ne touche pas output_name si output_name_edited === true (le préréglage auto, lui, est recalculé)
    {
      const edited = base({ output_name: "Mon nom à moi", output_name_edited: true });
      const r = reapplyAuto([edited], auto, { nameFor });
      expect(r.files[0]).toMatchObject({ preset_id: "p-anim-s", output_name: "Mon nom à moi", output_name_edited: true });
      expect(r.namesChanged).toBe(0);
    }
    // sans nameFor (appels historiques) : jamais de recalcul de nom
    {
      const r = reapplyAuto([base()], auto);
      expect(r.files[0]).toMatchObject({ preset_id: "p-anim-s", output_name: "Bluey calculé" });
    }
    // only : ne rejoue que les chemins demandés
    {
      const a = base({ path: "a" }), b = base({ path: "b" });
      const r = reapplyAuto([a, b], auto, { nameFor, only: new Set(["b"]) });
      expect(r.files[0]).toBe(a);
      expect(r.files[1].preset_id).toBe("p-anim-s");
    }
  });
});
