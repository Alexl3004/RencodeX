// ─────────────────────────────────────────────────────────────────────────────
// advancedRubrics.ts — les rubriques de l'onglet « Avancé », rangées par usage, et la ligne qui résume chacune. Logique pure.
//
// Les ids d'onglet (préférences, raccourcis, `focusTab`) ne changent pas : une rubrique correspond à un onglet, sauf
//  · « Essai d'encodage », qui a sa propre ligne mais partage l'onglet « configuration » ;
//  · « Fichier source », qui réunit « infos » et l'ancien onglet « analyse ».
// ─────────────────────────────────────────────────────────────────────────────

import { codecShortLabel } from "#lib/fileTable/rowSignals";
import type { AppFile } from "#lib/stores/types";
import { formatSize } from "#lib/utils";
import { videoLine } from "./infosCards";
import type { InspectorTab } from "./inspectorModel";
import { roughClock } from "./summaryText";

export const RUBRICS = ["reglages", "essai", "chapitres", "source", "commande"] as const;
export type RubricId = (typeof RUBRICS)[number];

export const RUBRIC_TAB: Record<RubricId, InspectorTab> = {
  reglages: "configuration", essai: "configuration", chapitres: "chapitre", source: "infos", commande: "commande",
};

/** Rubrique qui montre un onglet « avancé » ; `null` pour les autres onglets. */
export function rubricOf(tab: InspectorTab): RubricId | null {
  if (tab === "analyse") return "source";
  return RUBRICS.find((r) => RUBRIC_TAB[r] === tab) ?? null;
}

export interface RubricInput {
  files: readonly AppFile[];
  /** Préréglages distincts des fichiers, en clair. */
  presets: readonly string[];
  /** Encodage du fichier seul (« H.265, CQ 28 » ou « copie de la vidéo ») ; vide en multi. */
  encode?: string;
  /** Des changements de langues attendent d'être appliqués. */
  draft?: boolean;
  /** Essai du fichier seul : avancement, ou taille finale et gain. */
  sample?: { pct: number } | { full: string; gain: string } | null;
  /** Durée testée (« 30 s », « 3 × 10 s »). */
  sampleSpan?: string;
}

/** Rubriques à montrer : l'essai demande un fichier seul et prêt. */
export function visibleRubrics(files: readonly Pick<AppFile, "status">[]): RubricId[] {
  return RUBRICS.filter((r) => r !== "essai" || (files.length === 1 && files[0].status === "ready"));
}

export function rubricLabel(id: RubricId, count: number, report = false): string {
  const many = count > 1;
  switch (id) {
    case "reglages": return many ? "Langues et encodage" : "Paramètres d'encodage";
    case "essai": return "Essai d'encodage";
    case "chapitres": return "Chapitres";
    case "source": return many ? "Fichiers source" : report ? "Rapport et fichier source" : "Fichier source";
    case "commande": return many ? "Commandes FFmpeg" : "Commande FFmpeg";
  }
}

const list = (parts: readonly (string | false | null | undefined)[]) => parts.filter(Boolean).join(", ");
const chaptersOf = (f: Pick<AppFile, "chapters" | "custom_chapters">) => (f.custom_chapters ?? f.chapters ?? []).length;
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function chapters(files: readonly AppFile[]): string {
  if (files.length === 1) {
    const f = files[0], n = chaptersOf(f), edited = f.custom_chapters != null;
    if (n === 0) return edited && (f.chapters?.length ?? 0) > 0 ? "Tous retirés" : "Aucun";
    return list([plural(n, "chapitre"), edited && "modifiés"]);
  }
  const counts = files.map(chaptersOf).filter((n) => n > 0);
  if (counts.length === 0) return "Aucun";
  const same = new Set(counts).size === 1 ? plural(counts[0], "chapitre") : "des chapitres";
  const without = files.length - counts.length;
  return list([`${plural(counts.length, "fichier")} avec ${same}`, without > 0 && `${without} sans`]);
}

function source(files: readonly AppFile[]): string {
  if (files.length === 1) return videoLine(files[0]) || "Pas encore analysé";
  const mb = files.reduce((n, f) => n + (f.size_mb || 0), 0);
  const secs = files.reduce((n, f) => n + (f.duration_secs || 0), 0);
  const codecs = [...new Set(files.map((f) => codecShortLabel(f)).filter((c) => c !== "—"))];
  return list([mb > 0 && formatSize(mb), secs > 0 && roughClock(secs), codecs.length > 2 ? `${codecs.length} codecs` : codecs.join(" et ")]);
}

/** Ligne sous le nom d'une rubrique : ce qu'elle contient, pour ne pas avoir à l'ouvrir. */
export function rubricSummary(id: RubricId, i: RubricInput): string {
  const many = i.files.length > 1;
  switch (id) {
    case "reglages": {
      if (i.draft) return "Changements à appliquer";
      const preset = i.presets.length > 1 ? `${i.presets.length} préréglages différents` : i.presets[0] && `préréglage ${i.presets[0]}`;
      const text = many ? list(["langues selon chaque fichier", preset]) : list([preset, i.encode]);
      return text.charAt(0).toUpperCase() + text.slice(1);
    }
    case "essai":
      if (i.sample && "pct" in i.sample) return `En cours, ${i.sample.pct} %`;
      if (i.sample) return list([i.sample.full, i.sample.gain]);
      return `Estimer la taille finale sur un extrait de ${i.sampleSpan ?? "30 s"}`;
    case "chapitres": return chapters(i.files);
    case "source": return source(i.files);
    case "commande": return many ? `${i.files.length} commandes à copier ou à enregistrer` : "À copier ou à enregistrer en script";
  }
}
