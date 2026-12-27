// listDefaults.ts — passage unique aux nouveaux réglages par défaut de la liste (deux lignes, avec image).
//
// Les réglages d'apparence sont enregistrés en bloc : l'ancien défaut (« une ligne », « aucune miniature ») y est écrit
// même si personne ne l'a choisi, et masquerait le nouveau. Au premier lancement, une liste restée sur ces deux valeurs
// passe donc au nouvel affichage. Une miniature déjà choisie signale un réglage voulu : rien ne change. Le témoin est
// posé dans tous les cas : un retour à « une ligne » est ensuite respecté.
//
// Appelé par les deux magasins concernés avant leur première lecture (le premier appel fait le travail).

/** Mêmes clés que `APPEARANCE_STORAGE_KEY` et `QUEUE_DISPLAY_STORAGE_KEY` (les importer ferait un cycle ; vérifié par test). */
export const LIST_DEFAULTS_KEYS = { appearance: "rencodex.appearance", display: "rencodex.queueDisplay" } as const;
export const LIST_DEFAULTS_FLAG = "rencodex.listDefaults";

type KeyValue = Pick<Storage, "getItem" | "setItem">;

function readObject(store: KeyValue, key: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(store.getItem(key) ?? "null");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null; // valeur corrompue : le magasin concerné reprendra ses défauts
  }
}

export function migrateListDefaults(store: KeyValue | undefined = typeof localStorage === "undefined" ? undefined : localStorage): void {
  if (!store) return;
  try {
    if (store.getItem(LIST_DEFAULTS_FLAG) !== null) return;
    const appearance = readObject(store, LIST_DEFAULTS_KEYS.appearance);
    const display = readObject(store, LIST_DEFAULTS_KEYS.display);
    if (display?.listThumb === undefined || display.listThumb === "none") {
      if (display) store.setItem(LIST_DEFAULTS_KEYS.display, JSON.stringify({ ...display, listThumb: "capture" }));
      if (appearance?.listLines === "one") store.setItem(LIST_DEFAULTS_KEYS.appearance, JSON.stringify({ ...appearance, listLines: "two" }));
    }
    store.setItem(LIST_DEFAULTS_FLAG, "2");
  } catch {
    /* stockage indisponible : les défauts s'appliquent */
  }
}
