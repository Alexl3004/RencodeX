// verifyLevels.svelte.ts — choix du niveau de vérification (Encodage › Vérification des encodages) : applique un niveau
// prêt, met de côté les critères personnalisés et retient le repli du tableau. Gardés d'une session à l'autre
// (stockage local), comme les modèles du nom de sortie (nameModels.svelte.ts).

import { encoder } from "#lib/stores/encoder.svelte";
import type { VerifyCheckId, VerifyCheckOverrides } from "#lib/stores/types";
import { VERIFY_OVERRIDE_VALUES, sanitizeCheckOverrides } from "#lib/stores/encoding/verify";
import { ESSENTIAL_OVERRIDES, matchVerifyLevel, type VerifyLevelId } from "#lib/stores/encoding/verifyLevels";

export const SAVED_CHECKS_STORAGE_KEY = "rencodex.verifyLevel.custom";
export const CHECK_TABLE_STORAGE_KEY = "rencodex.verifyLevel.tableOpen";

const read = (key: string): string | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* stockage indisponible : le choix reste en mémoire */ }
};

/** Critères mis de côté ; illisibles ou identiques à un niveau prêt → rien. */
export function parseSavedChecks(raw: string | null): VerifyCheckOverrides | null {
  if (!raw) return null;
  try {
    const o = sanitizeCheckOverrides(JSON.parse(raw));
    return matchVerifyLevel(o) === "custom" ? o : null;
  } catch { return null; }
}

class VerifyLevels {
  /** Critères personnalisés mis de côté quand on choisit un niveau prêt : « Personnalisée » les rétablit. */
  savedCustom = $state<VerifyCheckOverrides | null>(parseSavedChecks(read(SAVED_CHECKS_STORAGE_KEY)));
  /** « Tous les critères » déplié. */
  tableOpen = $state(read(CHECK_TABLE_STORAGE_KEY) === "1");

  setTableOpen(open: boolean) {
    if (open === this.tableOpen) return;
    this.tableOpen = open;
    write(CHECK_TABLE_STORAGE_KEY, open ? "1" : "0");
  }

  pick(id: VerifyLevelId) {
    // « Aucune » ne touche pas aux critères : réactiver la vérification (menu, revue) les retrouve.
    if (id === "none") { encoder.setVerifyEnabled(false); return; }
    const current = { ...encoder.verifyCheckOverrides };
    const isCustom = matchVerifyLevel(current) === "custom";
    if (id === "custom") {
      if (!isCustom && !this.savedCustom) return;
      if (!isCustom && this.savedCustom) this.#apply(this.savedCustom);
    } else {
      if (isCustom) {
        this.savedCustom = current;
        write(SAVED_CHECKS_STORAGE_KEY, JSON.stringify(current));
      }
      this.#apply(id === "essential" ? ESSENTIAL_OVERRIDES : {});
    }
    encoder.setVerifyEnabled(true);
  }

  /** « Tout remettre par défaut » : retour à « Complète ». Des critères personnalisés en cours sont oubliés. */
  reset() {
    if (matchVerifyLevel(encoder.verifyCheckOverrides) === "custom") {
      this.savedCustom = null;
      write(SAVED_CHECKS_STORAGE_KEY, null);
    }
    encoder.resetVerifyCheckOverrides();
  }

  #apply(target: VerifyCheckOverrides) {
    encoder.resetVerifyCheckOverrides();
    for (const mode of VERIFY_OVERRIDE_VALUES) {
      const ids = (Object.keys(target) as VerifyCheckId[]).filter((id) => target[id] === mode);
      if (ids.length) encoder.setVerifyCheckOverride(ids, mode);
    }
  }
}

export const verifyLevels = new VerifyLevels();
