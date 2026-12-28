// nameModels.svelte.ts — modèles du nom de sortie : choix d'un modèle prêt, modèle personnalisé mis de côté, repli du
// tableau des blocs. Partagé par la page Nommage › Nom de sortie (les cartes) et le menu Nommage ▸ Modèle.
// Le modèle mis de côté et le repli sont gardés d'une session à l'autre (stockage local).

import { encoder } from "#lib/stores/encoder.svelte";
import type { MediaKind } from "#lib/stores/types";
import { CUSTOM_TEMPLATE_ID, TEMPLATE_PRESETS, matchTemplatePreset, parseSavedTemplates } from "./namingMenuModel";

export const SAVED_MODEL_STORAGE_KEY = "rencodex.nameModel.custom";
export const BLOCK_TABLE_STORAGE_KEY = "rencodex.nameModel.tableOpen";

const read = (key: string): string | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
};
const write = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch { /* stockage indisponible : le choix reste en mémoire */ }
};

class NameModels {
  /** Modèle personnalisé mis de côté quand on choisit un modèle prêt : « Personnalisé » le rétablit. */
  savedCustom = $state<Record<MediaKind, string> | null>(parseSavedTemplates(read(SAVED_MODEL_STORAGE_KEY)));
  /** « Tous les blocs et leurs écritures » déplié. */
  tableOpen = $state(read(BLOCK_TABLE_STORAGE_KEY) === "1");

  setTableOpen(open: boolean) {
    if (open === this.tableOpen) return;
    this.tableOpen = open;
    write(BLOCK_TABLE_STORAGE_KEY, open ? "1" : "0");
  }

  /** Applique un modèle aux trois types de média (`CUSTOM_TEMPLATE_ID` = celui mis de côté). */
  pick(id: string) {
    const current = { ...encoder.namingTemplates };
    const target = id === CUSTOM_TEMPLATE_ID ? this.savedCustom : TEMPLATE_PRESETS.find((p) => p.id === id)?.templates;
    if (!target) return;
    if (matchTemplatePreset(current) === null) {
      this.savedCustom = current;
      write(SAVED_MODEL_STORAGE_KEY, JSON.stringify(current));
    }
    for (const kind of ["movie", "series", "anime"] as const) {
      if (current[kind] !== target[kind]) encoder.setNamingTemplate(kind, target[kind]);
    }
  }
}

export const nameModels = new NameModels();
