// chaptersModel.ts — logique pure de la vue multi de l'onglet « Chapitre » (lot C3).
//
// La source des chapitres reste `chapterEdits.ts` (`effectiveChapters`, `formatTimecode`,
// `chapterLabel`) : ce module ne fait que les mettre en forme et les agréger. Aucune dépendance
// Svelte / Tauri / store. Le mono (ChapitreTab, B3) garde ses éditeurs inline et n'en dépend pas.

import type { ChapterInfo } from "$lib/stores/types";
import { chapterLabel, formatTimecode } from "$lib/stores/encoding/chapterEdits";

export interface FormattedChapter {
  /** « 01 », « 02 »… */
  num: string;
  /** Début, même format que le mono (« 5:12 », « 1:02:03 »). */
  time: string;
  /** Titre, ou « Chapitre N » quand il est vide. */
  title: string;
  /** Le titre vient du fichier (faux = libellé de repli, affiché atténué). */
  hasTitle: boolean;
}

/** Ligne d'un chapitre. `index` = position dans la liste (0 = premier). */
export function formatChapter(chapter: ChapterInfo, index: number): FormattedChapter {
  const hasTitle = (chapter.title ?? "").trim() !== "";
  return {
    num: String(index + 1).padStart(2, "0"),
    time: formatTimecode(chapter.start_secs),
    title: chapterLabel(chapter.title ?? "", index),
    hasTitle,
  };
}

export function formatFileChapters(chapters: readonly ChapterInfo[]): FormattedChapter[] {
  return chapters.map((c, i) => formatChapter(c, i));
}

export interface ChaptersAggregate {
  fileCount: number;
  totalChapters: number;
  filesWithChapters: number;
  filesWithoutChapters: number;
}

/** Agrégat de plusieurs fichiers : total de chapitres, fichiers avec / sans chapitre. */
export function aggregateChapters(items: readonly { chapters: readonly ChapterInfo[] }[]): ChaptersAggregate {
  const totalChapters = items.reduce((n, i) => n + i.chapters.length, 0);
  const filesWithChapters = items.filter((i) => i.chapters.length > 0).length;
  return {
    fileCount: items.length,
    totalChapters,
    filesWithChapters,
    filesWithoutChapters: items.length - filesWithChapters,
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** « 3 fichiers · 20 chapitres · 1 fichier sans chapitre » (dernier segment omis à 0). */
export function chaptersSummary(agg: ChaptersAggregate): string {
  return [
    plural(agg.fileCount, "fichier"),
    plural(agg.totalChapters, "chapitre"),
    ...(agg.filesWithoutChapters > 0 ? [`${plural(agg.filesWithoutChapters, "fichier")} sans chapitre`] : []),
  ].join(" · ");
}

/** Texte d'en-tête de groupe : « 12 chapitres » / « 1 chapitre » / « pas de chapitres ». */
export function chapterCountText(count: number): string {
  return count > 0 ? plural(count, "chapitre") : "pas de chapitres";
}
