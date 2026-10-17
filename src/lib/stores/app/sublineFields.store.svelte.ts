// sublineFields.store.svelte.ts
// Informations affichées sous le nom des fichiers encodés (onglet « Fichiers & réglages »).
// Lecture / écriture : FilesTab. Persisté en localStorage ; valeur corrompue → défaut.

import {
  DEFAULT_SUBLINE_FIELDS,
  sanitizeSublineFields,
  type SublineFieldId,
} from "../files/encodedFiles";

const STORAGE_KEY = "rencodex.filesSubline.v1";

class SublineFieldsStore {
  fields = $state<SublineFieldId[]>([...DEFAULT_SUBLINE_FIELDS]);
  /** Afficher le sous-titre même quand le panneau est assez large pour toutes les colonnes. */
  always = $state(false);

  constructor() {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        const o = JSON.parse(raw);
        this.fields = sanitizeSublineFields(o?.fields);
        this.always = o?.always === true;
      }
    } catch {
      /* JSON corrompu → défaut */
    }
  }

  #persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ fields: this.fields, always: this.always }));
    } catch {
      /* quota / indisponible : on garde l'état en mémoire */
    }
  }

  has(id: SublineFieldId): boolean {
    return this.fields.includes(id);
  }

  toggle(id: SublineFieldId) {
    this.fields = sanitizeSublineFields(
      this.has(id) ? this.fields.filter((f) => f !== id) : [...this.fields, id],
    );
    this.#persist();
  }

  setAlways(v: boolean) {
    this.always = v;
    this.#persist();
  }

  reset() {
    this.fields = [...DEFAULT_SUBLINE_FIELDS];
    this.always = false;
    this.#persist();
  }
}

export const sublineFields = new SublineFieldsStore();
