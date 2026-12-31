// ─────────────────────────────────────────────────────────────────────────────
// quickMenus.ts — barre de menus RÉDUITE (direction « Studio », lot 5b), logique pure.
//
// La navigation passe par le rail et les espaces de travail ; la barre de titre ne garde que des RÉGLAGES RAPIDES :
//   Fichier    : Ajouter des fichiers…, Ajouter un dossier…, Dossiers récents ▸, Vider la session (actions rendues par MenuBar).
//   Encodage   : Presets ▸ et Attribution automatique ▸ (rendus par MenuBar), Règles audio ▸, Vérification ▸,
//                Dossier de sortie ▸, Rangement ▸.
//   Nommage    : Nom de sortie ▸, Mise en forme ▸, Team ▸, Langues ▸, Banc d'essai ▸.
//   Paramètres : Apparence ▸, Animations ▸, Notifications ▸, Détection ▸, OpenSubtitles ▸, FFmpeg ▸, Bot Discord ▸,
//                Sauvegardes ▸.
//   Aide       : À propos ▸ (recherche de mise à jour), puis Visite guidée, Raccourcis clavier, Journal des modifications.
// Les entrées qui ne faisaient qu'ouvrir une section restent hors de la barre (rail, espaces, palette), sauf celles
// de l'Aide, qui n'ont pas d'autre point d'entrée visible.
// `MENUS` n'est pas modifié : il décrit toujours l'organisation des sections (espaces, palette, raccourcis).
// ─────────────────────────────────────────────────────────────────────────────

import { MENUS, type InlineSubmenuId, type MenuDef, type MenuEntry, type MenuId, type MenuRow, type WindowId } from "./windowsModel";

/** Sous-menus en ligne gardés dans chaque menu de la barre (dans l'ordre d'affichage). */
export const QUICK_SUBMENUS: Readonly<Partial<Record<MenuId, readonly InlineSubmenuId[]>>> = {
  file: [],
  encoding: ["encoding-audio", "encoding-verify", "output", "library"],
  renaming: ["naming-template", "naming-langtags", "naming-preview"],
  settings: ["display", "motion", "notifications", "detection", "opensubtitles", "ffmpeg", "discord", "backups"],
  help: ["about"],
};

/** Entrées simples (ouvrent une fenêtre), après les sous-menus ; la première est précédée d'un trait. */
export const QUICK_ENTRIES: Readonly<Partial<Record<MenuId, readonly { windowId: WindowId; label?: string }[]>>> = {
  help: [
    { windowId: "help-tour" },
    { windowId: "help-setup" },
    { windowId: "settings-shortcuts", label: "Raccourcis clavier" },
    { windowId: "help-glossary" },
    { windowId: "help-changelog" },
  ],
};

/** Menus affichés dans la barre, dans l'ordre de `MENUS`. */
export const BAR_MENUS: readonly MenuDef[] = MENUS.filter((m) => QUICK_SUBMENUS[m.id] !== undefined);

/** Entrée de `MENUS` qui ouvre `windowId` (cherchée dans tous les menus). */
function findEntry(windowId: WindowId): MenuEntry | undefined {
  for (const m of MENUS) {
    const e = m.entries.find((x) => x.windowId === windowId && !x.parent);
    if (e) return e;
  }
  return undefined;
}

/**
 * Lignes d'un menu de la barre : un déclencheur par sous-menu gardé, puis les entrées simples. L'entrée qui porte un
 * sous-menu est cherchée dans TOUS les menus : « Dossier de sortie ▸ » vient du menu Fichier et s'affiche sous Encodage.
 */
export function quickMenuRows(id: MenuId): MenuRow[] {
  const rows: MenuRow[] = [];
  for (const sub of QUICK_SUBMENUS[id] ?? []) {
    for (const m of MENUS) {
      const entry = m.entries.find((e) => e.parent === sub);
      if (entry) { rows.push({ kind: "submenu", sub, entry }); break; }
    }
  }
  (QUICK_ENTRIES[id] ?? []).forEach((q, i) => {
    const found = findEntry(q.windowId);
    if (!found) return;
    const entry: MenuEntry = { label: q.label ?? found.label, windowId: q.windowId };
    rows.push({ kind: "entry", entry: i === 0 && rows.length > 0 ? { ...entry, separatorBefore: true } : entry });
  });
  return rows;
}
