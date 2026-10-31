// headerModel.ts — logique pure de l'en-tête fixe de l'inspecteur (titre + sous-ligne).
//
// Trois états, décidés ici et nulle part ailleurs :
//  - fantôme (aucune cible, ou cibles introuvables) : invite discrète, pas de sous-ligne ;
//  - mono : nom du fichier + « type · taille · durée · préréglage » (préréglage seulement s'il est fourni) ;
//  - multi : « N fichiers sélectionnés » + « taille · durée » (totaux).
// Les formateurs (taille, durée) sont ceux de l'onglet Infos : mêmes chaînes partout.

import { formatSize } from "#lib/utils";
import { formatDuration } from "#lib/stores/naming";

/** Ce que l'en-tête sait d'un fichier ciblé. */
export interface HeaderFile {
  filename: string;
  /** Libellé complet du type de contenu (« Film », « Série d'animation »…). */
  kindLabel: string;
  sizeMb: number;
  durationSecs: number;
  /** Libellé du préréglage effectif du fichier ; absent / vide → omis de la sous-ligne. */
  presetLabel?: string;
}

export type InspectorHeaderKind = "ghost" | "single" | "multi";

export interface InspectorHeaderModel {
  kind: InspectorHeaderKind;
  /** Ligne principale (nom du fichier, « N fichiers sélectionnés », ou invite en fantôme). */
  title: string;
  /** Sous-ligne ; chaîne vide si rien à dire (fantôme, valeurs inconnues). */
  subtitle: string;
}

export const HEADER_GHOST_TITLE = "Sélectionnez un fichier";

/** « 3 fichiers sélectionnés » / « 1 fichier sélectionné ». */
export function selectionTitle(count: number): string {
  return `${count} fichier${count > 1 ? "s" : ""} sélectionné${count > 1 ? "s" : ""}`;
}

/** Taille ; vide si inconnue (≤ 0, NaN). */
function sizeText(mb: number): string {
  return Number.isFinite(mb) && mb > 0 ? formatSize(mb) : "";
}

const sum = (xs: readonly number[]): number => xs.reduce((n, x) => n + (Number.isFinite(x) && x > 0 ? x : 0), 0);

/**
 * En-tête de l'inspecteur. `files` = fichiers réellement résolus parmi les cibles (un chemin périmé n'y figure pas).
 * Aucun fichier résolu → fantôme, même si le store annonce des cibles.
 */
export function inspectorHeader(files: readonly HeaderFile[]): InspectorHeaderModel {
  if (files.length === 0) return { kind: "ghost", title: HEADER_GHOST_TITLE, subtitle: "" };
  if (files.length === 1) {
    const f = files[0];
    return {
      kind: "single",
      title: f.filename,
      subtitle: [
        f.kindLabel, sizeText(f.sizeMb), formatDuration(f.durationSecs),
        f.presetLabel ? `Préréglage : ${f.presetLabel}` : "",
      ].filter(Boolean).join(" · "),
    };
  }
  return {
    kind: "multi",
    title: selectionTitle(files.length),
    subtitle: [sizeText(sum(files.map((f) => f.sizeMb))), formatDuration(sum(files.map((f) => f.durationSecs)))]
      .filter(Boolean).join(" · "),
  };
}
