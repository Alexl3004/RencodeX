// ─────────────────────────────────────────────────────────────────────────────
// libraryMenuModel.ts — contenu de Paramètres › Bibliothèque ▸ (barre de menus). Logique pure, testable : la barre
// fournit l'état (réglages + fichiers ciblés) et reçoit les lignes avec leur coche. Mêmes réglages que la fenêtre
// « Paramètres › Bibliothèque » : le menu n'en garde aucune copie.
// ─────────────────────────────────────────────────────────────────────────────

import type { AppFile, LibraryFileMode, LibraryReviewMode, LibrarySortConfig } from "../types";
import { FILE_MODE_OPTIONS, REVIEW_OPTIONS, fileLibraryMode } from "../encoding/librarySort";
import { buildRadios, type RadioRow } from "./radioMenuModel";

// Le sous-menu ne garde que l'essentiel (activer, racine, validation, fichier sélectionné). Types, saison, doublons,
// source du titre, fusion des dossiers et vérification se règlent dans la fenêtre « Bibliothèque… ».

export type LibraryToggleId = "enabled";

export interface LibraryMenuInput {
  config: LibrarySortConfig;
  /** Fichiers ciblés par l'inspecteur (sélection ∪ fichier focalisé) ; vide = aucun. */
  targets: readonly Pick<AppFile, "library_mode" | "status">[];
  /** Vrai si les fichiers ciblés peuvent encore être modifiés (ni en file, ni terminés). */
  canEditTargets: boolean;
}

export interface LibraryMenuModel {
  toggles: { id: LibraryToggleId; label: string; checked: boolean }[];
  /** Ligne d'état : racine courante, ou ce qui manque. */
  rootLine: string;
  rootPickLabel: string;
  reviewHeading: string;
  reviewRadios: RadioRow<LibraryReviewMode>[];
  /** Surcharge des fichiers ciblés (Auto / Jamais) ; `null` = aucun fichier ciblé. */
  fileHeading: string | null;
  fileRadios: RadioRow<Exclude<LibraryFileMode, "custom">>[] | null;
  /** Précision sous les radios de fichier (« Dossier imposé sur 1 fichier »…) ; `null` sinon. */
  fileLine: string | null;
  /** La validation est inactive tant que le tri est désactivé. */
  detailsDisabled: boolean;
  manageLabel: string;
  /** Valeur à droite de « Bibliothèque ▸ ». */
  value: string;
}

export const ROOT_MISSING_LINE = "Racine non définie";

export function buildLibraryMenu(i: LibraryMenuInput): LibraryMenuModel {
  const c = i.config;
  const root = c.root.trim().replace(/^"+|"+$/g, "").trim();
  const modes = i.targets.map((f) => fileLibraryMode(f));
  const uniform = modes.length > 0 && modes.every((m) => m === modes[0]) ? modes[0] : null;
  const customCount = modes.filter((m) => m === "custom").length;

  const fileOptions = FILE_MODE_OPTIONS.filter((o) => o.id !== "custom") as { id: "auto" | "off"; label: string }[];
  // « custom » n'a pas de ligne ici (il faut choisir un dossier : onglet Configuration) → aucun radio coché.
  const fileRadios = i.targets.length
    ? buildRadios(fileOptions, (uniform === "auto" || uniform === "off" ? uniform : "__none__") as "auto" | "off")
    : null;

  return {
    toggles: [{ id: "enabled", label: "Trier les fichiers encodés", checked: c.enabled }],
    rootLine: root ? `Racine : ${root}` : ROOT_MISSING_LINE,
    rootPickLabel: "Choisir la racine…",
    reviewHeading: "Valider les déplacements",
    reviewRadios: buildRadios(REVIEW_OPTIONS, c.review),
    fileHeading: i.targets.length ? (i.targets.length === 1 ? "Fichier sélectionné" : `${i.targets.length} fichiers sélectionnés`) : null,
    fileRadios,
    fileLine: !i.targets.length ? null
      : !i.canEditTargets ? "Plus modifiable (en file ou terminé)"
      : customCount ? `Dossier imposé sur ${customCount} fichier${customCount > 1 ? "s" : ""} : voir Configuration`
      : null,
    detailsDisabled: !c.enabled,
    manageLabel: "Bibliothèque…",
    value: c.enabled ? "Activé" : "Désactivé",
  };
}
