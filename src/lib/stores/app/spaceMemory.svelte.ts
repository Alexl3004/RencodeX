// ─────────────────────────────────────────────────────────────────────────────
// spaceMemory.svelte.ts — retient la dernière section de chaque espace (logique : spaceMemoryModel.ts).
//
// SpaceView appelle `remember()` à chaque section affichée ; le rail d'icônes (AppRail) ouvre `sectionFor()` au lieu de
// la première section de l'espace. Persisté dans localStorage à chaque changement.
// ─────────────────────────────────────────────────────────────────────────────

import type { SpaceId } from "./spacesModel";
import type { WindowId } from "./windowsModel";
import { SPACE_MEMORY_KEY, rememberSection, restoreSpaceMemory, sectionToOpen, type SpaceMemory } from "./spaceMemoryModel";

function readSaved(): string | null {
  try { return localStorage.getItem(SPACE_MEMORY_KEY); } catch { return null; }
}

let mem = $state<SpaceMemory>(restoreSpaceMemory(readSaved()));

export const spaceMemory = {
  /** Retient `id` comme dernière section de son espace (sans effet hors espace) et l'enregistre. */
  remember(id: WindowId): void {
    const next = rememberSection(mem, id);
    if (next === mem) return;
    mem = next;
    try { localStorage.setItem(SPACE_MEMORY_KEY, JSON.stringify(mem)); } catch { /* stockage indisponible */ }
  },
  /** Section à ouvrir pour `space` : la dernière visitée, sinon `fallback`. */
  sectionFor(space: SpaceId, fallback: WindowId): WindowId {
    return sectionToOpen(mem, space, fallback);
  },
};
