// ─────────────────────────────────────────────────────────────────────────────
// spacesModel.ts — espaces de travail (direction « Studio »), logique pure.
//
// Une fenêtre d'outil (WindowId) ne flotte plus au-dessus de l'Accueil : elle s'affiche EN PLACE, dans un espace qui
// regroupe les sections d'un même menu, avec une navigation à gauche (SpaceView.svelte). Les espaces sont DÉRIVÉS de
// `MENUS` (même ordre, mêmes libellés) : une seule source pour l'organisation des sections.
//   Préréglages ← Encodage · Nommage ← Nommage · Statistiques ← Statistiques ·
//   Paramètres ← Paramètres + « Dossiers et chemins » (porté par le menu Fichier) · Aide ← Aide (sans la visite guidée,
//   qui est une action).
// Logs n'est dans aucun espace : c'est une console flottante, ancrée à son bouton.
// ─────────────────────────────────────────────────────────────────────────────

import { MENUS, isOverlayWindow, type WindowId } from "./windowsModel";

export type SpaceId = "presets" | "naming" | "stats" | "settings" | "help";

export interface SpaceSection {
  windowId: WindowId;
  label: string;
}

export interface SpaceDef {
  id: SpaceId;
  label: string;
  sections: SpaceSection[];
}

/** Espace → menus d'où viennent ses sections (dans l'ordre). */
const SOURCES: readonly { id: SpaceId; label: string; menus: readonly string[] }[] = [
  { id: "presets", label: "Préréglages", menus: ["encoding"] },
  { id: "naming", label: "Nommage", menus: ["renaming"] },
  { id: "stats", label: "Statistiques", menus: ["stats"] },
  { id: "settings", label: "Paramètres", menus: ["settings", "file"] },
  { id: "help", label: "Aide", menus: ["help"] },
];

function buildSpaces(): SpaceDef[] {
  return SOURCES.map((src) => {
    const seen = new Set<WindowId>();
    const sections: SpaceSection[] = [];
    for (const menuId of src.menus) {
      const menu = MENUS.find((m) => m.id === menuId);
      for (const e of menu?.entries ?? []) {
        // Une fenêtre n'apparaît qu'une fois (ex. « Team » ouvre la même fenêtre que « Format, qualité et team »),
        // et la visite guidée (recouvrement) n'est pas une section.
        if (seen.has(e.windowId) || isOverlayWindow(e.windowId)) continue;
        seen.add(e.windowId);
        sections.push({ windowId: e.windowId, label: e.label.replace(/…$/, "") });
      }
    }
    return { id: src.id, label: src.label, sections };
  });
}

export const SPACES: readonly SpaceDef[] = buildSpaces();

/** Espace qui affiche une fenêtre ; `null` pour Logs (console flottante) et la visite guidée. */
export function spaceOf(id: WindowId | null | undefined): SpaceDef | null {
  if (!id) return null;
  return SPACES.find((s) => s.sections.some((x) => x.windowId === id)) ?? null;
}

/** Libellé de la section dans son espace (« Liste des presets »), ou `null`. */
export function sectionLabel(id: WindowId): string | null {
  return spaceOf(id)?.sections.find((x) => x.windowId === id)?.label ?? null;
}
