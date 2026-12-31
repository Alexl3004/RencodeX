// ─────────────────────────────────────────────────────────────────────────────
// spacesModel.ts — espaces de travail (direction « Studio »), logique pure.
//
// Une fenêtre d'outil (WindowId) ne flotte plus au-dessus de l'Accueil : elle s'affiche EN PLACE, dans un espace qui
// regroupe les sections d'un même menu, avec une navigation à gauche (SpaceView.svelte). Les espaces sont DÉRIVÉS de
// `MENUS` (même ordre, mêmes libellés) : une seule source pour l'organisation des sections.
//   Encodage ← Encodage (dont Sortie, Rangement, Déroulement du lot) · Nommage ← Nommage · Sorties ← Sorties · Statistiques ← Statistiques ·
//   Paramètres ← Paramètres · Aide ← Aide (sans la visite guidée,
//   qui est une action).
// Logs n'est dans aucun espace : c'est une console flottante, ancrée à son bouton.
// ─────────────────────────────────────────────────────────────────────────────

import { MENUS, WINDOW_ALIASES, isOverlayWindow, type WindowId } from "./windowsModel";

export type SpaceId = "presets" | "naming" | "releases" | "stats" | "settings" | "help";

export interface SpaceSection {
  windowId: WindowId;
  label: string;
  /** Famille affichée en intertitre dans la navigation de l'espace (Encodage, Paramètres). */
  group?: string;
}

export interface SpaceDef {
  id: SpaceId;
  label: string;
  sections: SpaceSection[];
}

type SectionGroup = { label: string; ids: readonly WindowId[] };

/** Familles des Paramètres (navigation en intertitres). Une section absente d'ici reste à la fin, sans famille. */
const SETTINGS_GROUPS: readonly SectionGroup[] = [
  { label: "Interface", ids: ["settings-appearance", "settings-motion", "settings-shortcuts", "settings-notifications"] },
  { label: "Outils", ids: ["settings-ffmpeg", "settings-hardware"] },
  { label: "Services en ligne", ids: ["settings-detection", "settings-opensubtitles", "settings-discord"] },
  { label: "Données", ids: ["settings-backups"] },
];

/** Familles de l'espace Encodage : préparer un encodage, puis son résultat, puis le lot. */
const ENCODING_GROUPS: readonly SectionGroup[] = [
  { label: "Réglages d'encodage", ids: ["encoding-presets", "encoding-auto-assign", "encoding-audio"] },
  { label: "Résultat", ids: ["settings-paths", "settings-library", "encoding-verify"] },
  { label: "Lot", ids: ["encoding-batch"] },
];

/** Espace → menus d'où viennent ses sections (dans l'ordre), et familles éventuelles (qui imposent l'ordre). */
const SOURCES: readonly { id: SpaceId; label: string; menus: readonly string[]; groups?: readonly SectionGroup[] }[] = [
  // Identifiant historique « presets » (mémoire des sections, raccourci « goto-presets ») ; libellé = celui du menu.
  { id: "presets", label: "Encodage", menus: ["encoding"], groups: ENCODING_GROUPS },
  { id: "naming", label: "Nommage", menus: ["renaming"] },
  { id: "releases", label: "Calendrier", menus: ["releases"] },
  { id: "stats", label: "Statistiques", menus: ["stats"] },
  { id: "settings", label: "Paramètres", menus: ["settings"], groups: SETTINGS_GROUPS },
  { id: "help", label: "Aide", menus: ["help"] },
];

/** Range les sections par famille (ordre des familles, puis ordre interne) ; les autres (« Vue d'ensemble ») passent devant. */
function applyGroups(sections: SpaceSection[], groups: readonly SectionGroup[]): SpaceSection[] {
  const grouped: SpaceSection[] = [];
  for (const g of groups) {
    for (const id of g.ids) {
      const s = sections.find((x) => x.windowId === id);
      if (s) grouped.push({ ...s, group: g.label });
    }
  }
  const rest = sections.filter((s) => !grouped.some((x) => x.windowId === s.windowId));
  return [...rest, ...grouped];
}

function buildSpaces(): SpaceDef[] {
  return SOURCES.map((src) => {
    const seen = new Set<WindowId>();
    const sections: SpaceSection[] = [];
    for (const menuId of src.menus) {
      const menu = MENUS.find((m) => m.id === menuId);
      for (const e of menu?.entries ?? []) {
        // Une fenêtre n'apparaît qu'une fois (ex. « Team » ouvre la même fenêtre que « Format, qualité et team »),
        // et ni la visite guidée (recouvrement) ni une fenêtre-alias (« Créer un préréglage », dans la bibliothèque) ne sont une section.
        if (seen.has(e.windowId) || isOverlayWindow(e.windowId) || WINDOW_ALIASES[e.windowId]) continue;
        seen.add(e.windowId);
        sections.push({ windowId: e.windowId, label: e.label.replace(/…$/, "") });
      }
    }
    return { id: src.id, label: src.label, sections: src.groups ? applyGroups(sections, src.groups) : sections };
  });
}

export const SPACES: readonly SpaceDef[] = buildSpaces();

/** Espace qui affiche une fenêtre ; `null` pour Logs (console flottante) et la visite guidée. */
export function spaceOf(id: WindowId | null | undefined): SpaceDef | null {
  if (!id) return null;
  return SPACES.find((s) => s.sections.some((x) => x.windowId === id)) ?? null;
}

/** Famille de la section dans son espace (« Encodage »), ou `null`. */
export function sectionGroup(id: WindowId): string | null {
  return spaceOf(id)?.sections.find((x) => x.windowId === id)?.group ?? null;
}

/** Libellé de la section dans son espace (« Bibliothèque des préréglages »), ou `null`. */
export function sectionLabel(id: WindowId): string | null {
  return spaceOf(id)?.sections.find((x) => x.windowId === id)?.label ?? null;
}
