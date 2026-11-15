// ─────────────────────────────────────────────────────────────────────────────
// spaceMemoryModel.ts — dernière section ouverte de chaque espace de travail, logique pure.
//
// Statistiques › Historique par fichier, retour à la file, puis clic sur Statistiques : l'espace rouvre Historique par
// fichier (et non sa première section). Une entrée par espace (Préréglages, Nommage, Statistiques, Paramètres, Aide),
// persistée dans localStorage (voir spaceMemory.svelte.ts) : retrouvée au lancement suivant.
// Chaque valeur relue est validée contre les sections de son espace : une section inconnue ou déplacée (stockage
// corrompu, ancienne version) est ignorée et l'espace rouvre sa section par défaut.
// ─────────────────────────────────────────────────────────────────────────────

import { SPACES, spaceOf, type SpaceId } from "./spacesModel";
import type { WindowId } from "./windowsModel";

export const SPACE_MEMORY_KEY = "rencodex.spaceMemory";

export type SpaceMemory = Partial<Record<SpaceId, WindowId>>;

const inSpace = (space: SpaceId, id: unknown): id is WindowId =>
  SPACES.some((s) => s.id === space && s.sections.some((x) => x.windowId === id));

/** Mémoire relue depuis le stockage ; seules les sections valides de chaque espace sont gardées. */
export function restoreSpaceMemory(raw: string | null): SpaceMemory {
  const out: SpaceMemory = {};
  if (!raw) return out;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return out; }
  if (typeof parsed !== "object" || parsed === null) return out;
  for (const s of SPACES) {
    const v = (parsed as Record<string, unknown>)[s.id];
    if (inSpace(s.id, v)) out[s.id] = v;
  }
  return out;
}

/** Retient `id` comme dernière section de son espace ; une fenêtre hors espace ne change rien. */
export function rememberSection(mem: SpaceMemory, id: WindowId): SpaceMemory {
  const space = spaceOf(id)?.id;
  if (!space || mem[space] === id) return mem;
  return { ...mem, [space]: id };
}

/** Section à ouvrir pour un espace : la dernière visitée, sinon `fallback` (sa section par défaut). */
export function sectionToOpen(mem: SpaceMemory, space: SpaceId, fallback: WindowId): WindowId {
  const id = mem[space];
  return id && inSpace(space, id) ? id : fallback;
}
