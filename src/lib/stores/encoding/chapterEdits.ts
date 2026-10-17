// chapterEdits.ts
// Édition des chapitres d'un fichier : renommer, supprimer, ou en générer toutes les N minutes
// quand la source n'en a pas. Pur (aucune dépendance Svelte / Tauri) → testable seul.
//
// ⚠ Pendant Rust : `chapters_ffmetadata`, `chapters_map_arg` et `active_custom_chapters` dans
//   `services/media/metadata_args.rs`. Même sémantique des deux côtés :
//   - `custom_chapters` absent / null = chapitres de la source (selon `chapters_mode`) ;
//   - liste vide = aucun chapitre en sortie ;
//   - « Supprimer les chapitres » (`chapters_mode === "remove"`) l'emporte sur toute édition ;
//   - la fin d'un chapitre est le début du suivant (le dernier va jusqu'à la fin du fichier).

import type { AppFile, ChapterInfo, ChaptersMode } from "../types";

/** Plafond de chapitres (identique à `MAX_CHAPTERS` côté ffprobe, `services/probe.rs`). */
export const MAX_CHAPTERS = 1000;
/** Intervalle de génération : bornes proposées dans l'éditeur (minutes). */
export const MIN_GENERATE_MINUTES = 1;
export const DEFAULT_GENERATE_MINUTES = 5;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** « 1:02:03 » / « 12:03 » (secondes entières, arrondi vers le bas). */
export function formatTimecode(secs: number): string {
  const t = Math.max(0, Math.floor(Number.isFinite(secs) ? secs : 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Titre affiché d'un chapitre sans titre : « Chapitre 3 ». */
export function chapterLabel(title: string, index: number): string {
  return title.trim() || `Chapitre ${index + 1}`;
}

/**
 * Remet une liste de chapitres en ordre et recalcule les fins : chaque chapitre finit où le
 * suivant commence, le dernier à `durationSecs` (au moins son propre début).
 * Les débuts négatifs ou non finis sont écartés ; la liste est plafonnée à `MAX_CHAPTERS`.
 */
export function relinkChapters(list: readonly ChapterInfo[], durationSecs: number): ChapterInfo[] {
  const sorted = list
    .filter((c) => Number.isFinite(c.start_secs) && c.start_secs >= 0)
    .map((c) => ({ start_secs: round3(c.start_secs), end_secs: c.end_secs, title: c.title ?? "" }))
    .sort((a, b) => a.start_secs - b.start_secs)
    .slice(0, MAX_CHAPTERS);
  const total = Number.isFinite(durationSecs) ? durationSecs : 0;
  return sorted.map((c, i) => ({
    ...c,
    end_secs: round3(Math.max(c.start_secs, i + 1 < sorted.length ? sorted[i + 1].start_secs : total)),
  }));
}

/** Copie profonde (le brouillon de la fenêtre ne doit jamais partager d'objets avec le store). */
export function cloneChapters(list: readonly ChapterInfo[] | null | undefined): ChapterInfo[] {
  return (list ?? []).map((c) => ({ ...c }));
}

/** Chapitres effectifs d'un fichier : ceux édités s'il y en a, sinon ceux de la source. */
export function effectiveChapters(file: Pick<AppFile, "chapters" | "custom_chapters">): ChapterInfo[] {
  return file.custom_chapters ?? file.chapters ?? [];
}

/** Le fichier a-t-il des chapitres édités à la main ? */
export function hasChapterEdits(file: Pick<AppFile, "custom_chapters">): boolean {
  return file.custom_chapters != null;
}

/** Chapitres édités à envoyer dans le job (copie), ou `null` : source inchangée / suppression demandée. */
export function customChaptersFor(
  file: Pick<AppFile, "custom_chapters">,
  mode: ChaptersMode,
): ChapterInfo[] | null {
  if (mode === "remove" || file.custom_chapters == null) return null;
  return cloneChapters(file.custom_chapters);
}

const sameChapter = (a: ChapterInfo, b: ChapterInfo) =>
  Math.abs(a.start_secs - b.start_secs) < 0.0005 &&
  Math.abs(a.end_secs - b.end_secs) < 0.0005 &&
  (a.title ?? "").trim() === (b.title ?? "").trim();

/** Deux listes de chapitres identiques (débuts, fins et titres) ? */
export function sameChapters(a: readonly ChapterInfo[], b: readonly ChapterInfo[]): boolean {
  return a.length === b.length && a.every((c, i) => sameChapter(c, b[i]));
}

/**
 * Valeur à stocker sur le fichier après édition : `null` (= rien d'édité) quand le brouillon
 * redonne exactement les chapitres de la source, sinon le brouillon recalé.
 */
export function editedChapters(
  draft: readonly ChapterInfo[],
  source: readonly ChapterInfo[] | undefined,
  durationSecs: number,
): ChapterInfo[] | null {
  const next = relinkChapters(draft, durationSecs);
  const src = relinkChapters(source ?? [], durationSecs);
  return sameChapters(next, src) ? null : next;
}

/** Renomme le chapitre `index` (titre vide = titre retiré, affiché « Chapitre N »). */
export function renameChapter(list: readonly ChapterInfo[], index: number, title: string): ChapterInfo[] {
  return list.map((c, i) => (i === index ? { ...c, title } : { ...c }));
}

/**
 * Supprime le chapitre `index` : le précédent absorbe sa durée (via `relinkChapters`).
 * Index hors liste → liste inchangée.
 */
export function removeChapter(list: readonly ChapterInfo[], index: number, durationSecs: number): ChapterInfo[] {
  if (index < 0 || index >= list.length) return cloneChapters(list);
  return relinkChapters(list.filter((_, i) => i !== index), durationSecs);
}

/** Nombre de chapitres qu'une génération toutes les `everyMinutes` minutes produirait. */
export function generatedCount(durationSecs: number, everyMinutes: number): number {
  if (!(durationSecs > 0) || !(everyMinutes > 0)) return 0;
  const step = everyMinutes * 60;
  // Un début tombant pile sur la fin du fichier ne ferait qu'un chapitre de durée nulle.
  return Math.ceil(durationSecs / step - 1e-9);
}

/** Intervalle valide (minutes) : fini, ≥ `MIN_GENERATE_MINUTES`, et pas plus de `MAX_CHAPTERS` chapitres. */
export function isValidInterval(durationSecs: number, everyMinutes: number): boolean {
  return (
    Number.isFinite(everyMinutes) &&
    everyMinutes >= MIN_GENERATE_MINUTES &&
    generatedCount(durationSecs, everyMinutes) <= MAX_CHAPTERS
  );
}

/**
 * Génère un chapitre toutes les `everyMinutes` minutes (0:00, N:00, 2N:00…) jusqu'à la fin du fichier,
 * titrés « Chapitre 1 », « Chapitre 2 »… Liste vide si la durée ou l'intervalle est invalide.
 */
export function generateChapters(durationSecs: number, everyMinutes: number): ChapterInfo[] {
  if (!isValidInterval(durationSecs, everyMinutes)) return [];
  const count = generatedCount(durationSecs, everyMinutes);
  const step = everyMinutes * 60;
  const out: ChapterInfo[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ start_secs: round3(i * step), end_secs: 0, title: `Chapitre ${i + 1}` });
  }
  return relinkChapters(out, durationSecs);
}
