// finderModel.ts — fenêtre « Rechercher des sous-titres » : ce que vaut un résultat, lequel proposer, et ce que coûte
// la validation. Pur : aucune dépendance Svelte / Tauri. L'état de la fenêtre est dans subtitleFinder.svelte.ts.

import type { AppFile } from "#lib/stores/types";
import { normalizeTitle } from "#lib/stores/files/animationTitles";
import { lookupTitleOf } from "#lib/stores/files/remoteLookup";
import { formatFps } from "#lib/inspector/infosModel";
import { episodeCode, isPrecise, type SearchTarget, type SubtitleSearchResult } from "./searchModel";
import { appLangFromOpenSubtitles } from "./syncModel";

// ── Correspondance ──────────────────────────────────────────────────────────

/** `file` : empreinte identique · `work` : bon film ou bon épisode · `check` : trouvé par le nom, rien ne le confirme. */
export type Match = "file" | "work" | "check";

const differs = (found: number | null, wanted: number | null): boolean => found !== null && wanted !== null && found !== wanted;

export function matchOf(r: SubtitleSearchResult, t: SearchTarget): Match {
  if (r.moviehash_match) return "file";
  if (!isPrecise(t)) return "check";
  const other = t.work!.type === "movie"
    ? differs(r.tmdb_id, t.work!.id)
    : differs(r.parent_tmdb_id, t.work!.id) || differs(r.season_number, t.season) || differs(r.episode_number, t.episode);
  return other ? "check" : "work";
}

export function matchLabel(m: Match, t: SearchTarget): string {
  if (m === "file") return "Même fichier";
  if (m === "check") return "À vérifier";
  return t.work?.type === "movie" ? "Bon film" : "Bon épisode";
}

/** Œuvre à laquelle OpenSubtitles rattache le résultat : « Monster (2003) », « Monster High, S01E12 ». */
export function foundWork(r: SubtitleSearchResult): string {
  const title = r.title?.trim() ?? "";
  if (r.season_number !== null && r.episode_number !== null) return [title, episodeCode(r.season_number, r.episode_number)].filter(Boolean).join(", ");
  return title && r.year ? `${title} (${r.year})` : title;
}

// ── Cadence ─────────────────────────────────────────────────────────────────

const isPal = (fps: number) => Math.abs(fps - 25) < 0.1 || Math.abs(fps - 50) < 0.1;

/** Une version à 25 i/s est accélérée : ses sous-titres dérivent sur une vidéo à 24 ou 30 i/s, et inversement. */
export const drifts = (subFps: number, videoFps: number): boolean => subFps > 0 && videoFps > 0 && isPal(subFps) !== isPal(videoFps);

export function fpsText(subFps: number, videoFps: number): string {
  const sub = formatFps(subFps);
  if (!sub) return "Non indiquée";
  if (drifts(subFps, videoFps)) return `${sub}, la vidéo est à ${formatFps(videoFps)} : décalage probable`;
  return videoFps > 0 ? `${sub}, compatible avec la vidéo` : sub;
}

// ── Proposition ─────────────────────────────────────────────────────────────

/** Nom affiché : la version annoncée, sinon le nom du fichier de sous-titres. */
export const releaseName = (r: SubtitleSearchResult): string => r.release || r.file_name || "Sans nom";

/** Même nom sans le titre ni l'épisode, déjà donnés par la ligne : « 1080p.BluRay ». */
export const shortRelease = (r: SubtitleSearchResult): string => releaseName(r).replace(/^.*?S\d{1,2}E\d{1,4}[\s._-]+(?=\S)/i, "");

/** Piste complète dans cette langue. Une piste « forcée » ne traduit que quelques passages : elle ne compte pas. */
export function hasLanguage(f: Pick<AppFile, "streams" | "external_subs">, code: string): boolean {
  const lang = appLangFromOpenSubtitles(code);
  if (!lang) return false;
  const same = (l: string) => l === lang || appLangFromOpenSubtitles(l) === lang || (lang === "fre" && l === "fra") || (lang === "ger" && l === "deu") || (lang === "chi" && l === "zho");
  const full = (title?: string) => !/forc[eé]/i.test(title ?? "");
  return f.streams.some((s) => s.codec_type === "subtitle" && same(s.language) && full(s.title))
    || (f.external_subs ?? []).some((s) => same(s.language) && full(s.title));
}

/**
 * Meilleur résultat à proposer sans l'avis de l'utilisateur, dans l'ordre des langues ; `null` si aucun n'est assez sûr.
 * `results` : déjà filtrés et triés (`prepareResults`).
 */
export function autoPick(results: readonly SubtitleSearchResult[], t: SearchTarget, fps: number, languages: readonly string[], allowHearingImpaired: boolean): SubtitleSearchResult | null {
  const safe = results.filter((r) => {
    const m = matchOf(r, t);
    if (m === "check" || r.foreign_parts_only || r.ai_translated || r.machine_translated) return false;
    if (r.hearing_impaired && !allowHearingImpaired) return false;
    return m === "file" || !drifts(r.fps, fps);
  });
  for (const l of languages) {
    const best = safe.find((r) => r.language.toLowerCase() === l.toLowerCase());
    if (best) return best;
  }
  return null;
}

// ── Correction de plusieurs fichiers ────────────────────────────────────────

/** Fichiers de la même œuvre : corrigés ensemble. */
export function groupKey(f: Pick<AppFile, "path" | "cleaned">, t: SearchTarget): string {
  if (t.work) return `${t.work.type}:${t.work.id}`;
  const title = lookupTitleOf(f);
  return title ? `title:${normalizeTitle(title)}` : `path:${f.path}`;
}

/** Même correction à proposer aux autres épisodes. */
export type Spread = { season: number } | { shift: number };

/** Correction à étendre après avoir changé la saison ou l'épisode d'un fichier ; `null` si elle ne s'applique à aucun autre. */
export function spreadOf(before: SearchTarget, after: SearchTarget, others: readonly SearchTarget[]): Spread | null {
  if (after.season !== null && after.season !== before.season) {
    return others.some((t) => t.season !== after.season) ? { season: after.season } : null;
  }
  if (after.episode === null || before.episode === null || after.episode === before.episode) return null;
  const shift = after.episode - before.episode;
  const numbered = others.filter((t) => t.episode !== null);
  return numbered.length > 0 && numbered.every((t) => t.episode! + shift >= 1) ? { shift } : null;
}

export function applySpread(t: SearchTarget, s: Spread): SearchTarget {
  if ("season" in s) return { ...t, season: s.season };
  return t.episode === null ? t : { ...t, episode: t.episode + s.shift };
}

/** `count` : fichiers de l'œuvre, celui déjà corrigé compris. */
export const spreadLabel = (s: Spread, count: number): string =>
  "season" in s ? `Saison ${s.season} pour les ${count} fichiers` : count === 2 ? "Décaler aussi l'autre fichier" : `Décaler aussi les ${count - 1} autres`;

/** Champ Saison ou Épisode : nombre entier, vide = inconnu, `undefined` = saisie illisible. */
export function parseNumber(text: string, min: number): number | null | undefined {
  const t = text.trim();
  if (t === "") return null;
  return /^\d{1,4}$/.test(t) && Number(t) >= min ? Number(t) : undefined;
}

// ── Coût ────────────────────────────────────────────────────────────────────

/** Choix téléchargeables avec le quota restant, dans l'ordre des fichiers. Un sous-titre déjà récupéré ne coûte rien. */
export function affordable<T extends { cached: boolean }>(picks: readonly T[], remaining: number | null): T[] {
  let left = remaining ?? Number.POSITIVE_INFINITY;
  return picks.filter((p) => p.cached || left-- > 0);
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Ligne du pied : ce que la validation va consommer, et ce qui reste sans choix. */
export function costText(cost: number, picks: number, remaining: number | null, open: number): { text: string; short: boolean } {
  const without = open > 0 ? ` ${plural(open, "fichier")} sans choix.` : "";
  if (picks === 0) return { text: "Rien n'est téléchargé avant votre validation.", short: false };
  if (cost === 0) return { text: `Déjà récupéré${picks > 1 ? "s" : ""}, sans quota.${without}`, short: false };
  if (remaining === null) return { text: `${plural(cost, "téléchargement")}, quota restant inconnu.${without}`, short: false };
  if (cost > remaining) return { text: remaining === 0 ? "Quota épuisé pour aujourd'hui." : `Quota : ${plural(remaining, "téléchargement")} restant${remaining > 1 ? "s" : ""} pour ${cost} choix.`, short: true };
  return { text: `${plural(cost, "téléchargement")} sur ${remaining} restant${remaining > 1 ? "s" : ""} aujourd'hui.${without}`, short: false };
}
