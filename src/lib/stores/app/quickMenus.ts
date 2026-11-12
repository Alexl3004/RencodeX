// ─────────────────────────────────────────────────────────────────────────────
// quickMenus.ts — barre de menus RÉDUITE (direction « Studio », lot 5b), logique pure.
//
// La navigation passe par le rail et les espaces de travail ; la barre de titre ne garde que des RÉGLAGES RAPIDES :
//   Fichier    : Ouvrir des fichiers…, Ouvrir un dossier… (actions rendues par MenuBar, sans sous-menu).
//   Encodage   : Presets ▸ et Attribution automatique ▸ (rendus par MenuBar), Dossier de sortie ▸.
//   Paramètres : Apparence ▸, Notifications ▸, Bibliothèque ▸, Détection ▸, OpenSubtitles ▸, FFmpeg ▸, Bot Discord ▸,
//                Sauvegardes ▸.
// Les entrées qui ne faisaient qu'ouvrir une section disparaissent de la barre (elles restent dans les espaces).
// `MENUS` n'est pas modifié : il décrit toujours l'organisation des sections (espaces, palette, raccourcis).
// ─────────────────────────────────────────────────────────────────────────────

import { MENUS, type InlineSubmenuId, type MenuDef, type MenuId, type MenuRow } from "./windowsModel";

/** Sous-menus en ligne gardés dans chaque menu de la barre (dans l'ordre d'affichage). */
export const QUICK_SUBMENUS: Readonly<Partial<Record<MenuId, readonly InlineSubmenuId[]>>> = {
  file: [],
  encoding: ["output"],
  settings: ["display", "notifications", "library", "detection", "opensubtitles", "ffmpeg", "discord", "backups"],
};

/** Menus affichés dans la barre, dans l'ordre de `MENUS`. */
export const BAR_MENUS: readonly MenuDef[] = MENUS.filter((m) => QUICK_SUBMENUS[m.id] !== undefined);

/**
 * Lignes d'un menu de la barre : un déclencheur par sous-menu gardé. L'entrée qui porte le sous-menu est cherchée dans
 * TOUS les menus : « Dossier de sortie ▸ » vient du menu Fichier (retiré de la barre) et s'affiche sous Encodage.
 */
export function quickMenuRows(id: MenuId): MenuRow[] {
  const rows: MenuRow[] = [];
  for (const sub of QUICK_SUBMENUS[id] ?? []) {
    for (const m of MENUS) {
      const entry = m.entries.find((e) => e.parent === sub);
      if (entry) { rows.push({ kind: "submenu", sub, entry }); break; }
    }
  }
  return rows;
}
