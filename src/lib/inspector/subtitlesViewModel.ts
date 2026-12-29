/**
 * Onglet Inspector « Sous-titres » : textes et disponibilité de la recherche (testables sans rendu Svelte).
 * La recherche elle-même se fait dans sa fenêtre (`subtitleFinder`).
 */
import { episodeCode, type SearchTarget } from "#lib/subtitles/searchModel";

export const DISABLED_TEXT = "Recherche désactivée. Activez-la dans Paramètres › OpenSubtitles.";
export const INCOMPLETE_TEXT = "Configuration incomplète : ajoutez une clé API et vos identifiants dans Paramètres › OpenSubtitles.";
export const QUOTA_NOTE = "Un téléchargement consomme 1 unité de quota, même en cas d'échec. Chercher et comparer n'en consomme pas.";

export const searchLabel = (count: number): string => (count > 1 ? `Rechercher… (${count})` : "Rechercher…");

export function quotaText(resetIn: string | null): string {
  return resetIn ? `Quota épuisé. Réinitialisation : ${resetIn}.` : "Quota épuisé. Réessayez après la remise à zéro du quota.";
}

/** Ce qui empêche de chercher (`settings` : à régler dans les Paramètres) ou de télécharger ; `null` = rien. */
export function subtitlesBlock(i: { enabled: boolean; configured: boolean; quotaExhausted: boolean; resetIn: string | null }): { text: string; settings: boolean } | null {
  if (!i.enabled) return { text: DISABLED_TEXT, settings: true };
  if (!i.configured) return { text: INCOMPLETE_TEXT, settings: true };
  return i.quotaExhausted ? { text: quotaText(i.resetIn), settings: false } : null;
}

/** Œuvre cherchée pour la sélection. */
export function workText(targets: readonly SearchTarget[]): string {
  const works = new Map(targets.map((t) => [t.work ? `${t.work.type}:${t.work.id}` : "", t.work]));
  if (works.size > 1) return works.has("") ? "Plusieurs, dont certaines non reconnues" : `${works.size} œuvres`;
  const [work] = works.values();
  return work ? work.title || "Reconnue" : "Non reconnue, à choisir dans la recherche";
}

/** Épisode d'un seul fichier ; vide pour un film, une sélection, ou un fichier sans numéro et sans œuvre. */
export function episodeText(targets: readonly SearchTarget[]): string {
  const [t] = targets;
  if (!t || targets.length > 1 || t.work?.type === "movie") return "";
  if (t.season !== null && t.episode !== null) return episodeCode(t.season, t.episode);
  if (t.episode !== null) return `${t.episode}, saison à indiquer`;
  return t.work ? "À indiquer" : "";
}
