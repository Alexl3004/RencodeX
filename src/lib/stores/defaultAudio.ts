/**
 * Piste audio « par défaut » du fichier de sortie, par type de contenu.
 *
 * Miroir TypeScript de `src-tauri/src/services/default_audio.rs` : même règle,
 * utilisée pour l'aperçu dans les réglages. C'est le backend Rust qui écrit
 * réellement le flag `default` dans le fichier de sortie.
 *
 * Règle : langue préférée du type de contenu si présente → sinon ordre de repli
 * → sinon première piste.
 */
import type { MediaKind } from "./types";

export interface DefaultAudioRules {
  /** `false` → on ne touche pas aux flags « par défaut » de la source. */
  enabled: boolean;
  /** Langue audio préférée pour chaque type de contenu. */
  preferred: Record<MediaKind, string>;
  /** Ordre de repli quand la langue préférée est absente du fichier. */
  fallback: string[];
}

export const MEDIA_KINDS: MediaKind[] = ["anime", "series", "movie"];

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  anime: "Animé",
  series: "Série",
  movie: "Film",
};

export function defaultAudioRules(): DefaultAudioRules {
  return {
    enabled: false,
    preferred: { movie: "eng", series: "eng", anime: "jpn" },
    fallback: ["fre", "eng", "jpn"],
  };
}

const isLang = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Normalise une valeur lue depuis la config / un préréglage / un import (jamais d'exception). */
export function sanitizeDefaultAudioRules(raw: unknown): DefaultAudioRules {
  const base = defaultAudioRules();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const pref = (r.preferred && typeof r.preferred === "object" ? r.preferred : {}) as Record<string, unknown>;

  const seen = new Set<string>();
  const fallback = Array.isArray(r.fallback)
    ? r.fallback.filter(isLang).map((l) => l.trim().toLowerCase()).filter((l) => !seen.has(l) && seen.add(l))
    : base.fallback;

  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : base.enabled,
    preferred: {
      movie: isLang(pref.movie) ? pref.movie.trim().toLowerCase() : base.preferred.movie,
      series: isLang(pref.series) ? pref.series.trim().toLowerCase() : base.preferred.series,
      anime: isLang(pref.anime) ? pref.anime.trim().toLowerCase() : base.preferred.anime,
    },
    fallback,
  };
}

/**
 * Type de contenu pour le choix de la piste audio.
 *
 * - piste japonaise présente et (en 1ʳᵉ position, ou aucune piste anglaise) → animé
 *   (couvre « FR + JAP » où le français est listé en premier) ;
 * - saison/épisode détecté → série ;
 * - sinon → film.
 *
 * Volontairement plus tolérant que `isAnimeFile` (naming.ts), qui ne regarde que la
 * 1ʳᵉ piste et sert au choix du template de nom.
 */
export function detectAudioContentKind(file: {
  audio_langs: string[];
  cleaned?: { season_episode?: string } | undefined;
}): MediaKind {
  const langs = file.audio_langs;
  const hasJpn = langs.includes("jpn");
  if (hasJpn && (langs[0] === "jpn" || !langs.includes("eng"))) return "anime";
  return file.cleaned?.season_episode ? "series" : "movie";
}

/** Langue (parmi `available`) qui sera marquée « par défaut », ou `null` si rien à choisir. */
export function pickDefaultAudioLang(
  available: string[],
  kind: MediaKind,
  rules: Pick<DefaultAudioRules, "preferred" | "fallback">,
): string | null {
  if (available.length === 0) return null;
  const norm = (l: string) => l.trim().toLowerCase();
  const have = new Set(available.map(norm));
  for (const lang of [rules.preferred[kind], ...rules.fallback]) {
    if (lang && have.has(norm(lang))) return norm(lang);
  }
  return available[0] ? norm(available[0]) : null;
}

/** Copie profonde (les règles sont stockées dans des états réactifs et des préréglages). */
export function cloneDefaultAudioRules(r: DefaultAudioRules): DefaultAudioRules {
  return { enabled: r.enabled, preferred: { ...r.preferred }, fallback: [...r.fallback] };
}
