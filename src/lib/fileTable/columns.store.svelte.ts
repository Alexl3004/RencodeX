// columns.store.svelte.ts — état des colonnes du tableau de fichiers : visibilité, ordre,
// largeurs fixes mémorisées (px) et largeurs calculées pour le conteneur courant.
// Persisté sous `rencodex.fileTable.v2` (voir `columnsPrefs.ts`). Nom : jamais de largeur persistée.
//
// Partagé entre FileTable, l'import de configuration, les sauvegardes et la remise à zéro.
// L'API historique (`hidden`, `toggle`, `set`) est conservée pour ces consommateurs.

import { columnDef, type ColumnId } from "./columns";
import { computeWidths, resizeColumn, type ColumnWidths } from "./columnWidths";
import {
  defaultColumnsPrefs, hiddenFromVisibility, loadColumnsPrefs, reorderColumns, saveColumnsPrefs,
  visibilityFromHidden, type ColumnsPrefs,
} from "./columnsPrefs";

type Store = Pick<Storage, "getItem" | "setItem">;
const browserStorage = (): Store | null => (typeof localStorage !== "undefined" ? localStorage : null);

/** Délai d'écriture après un redimensionnement : le glisser émet un delta à chaque mouvement. */
const SAVE_DEBOUNCE_MS = 200;

export class ColumnsStore {
  visibility = $state<Record<ColumnId, boolean>>(defaultColumnsPrefs().visibility);
  order = $state<ColumnId[]>(defaultColumnsPrefs().order);
  /** Largeurs (px) des colonnes fixes déplacées à la main. Nom n'y figure jamais. */
  widthOverrides = $state<Partial<Record<ColumnId, number>>>({});
  /** Largeur utile du conteneur (px), fournie par le parent (mesure en A2b). 0 = pas encore mesurée. */
  containerWidth = $state(0);

  /** Colonnes affichées, dans l'ordre. */
  visibleIds = $derived(this.order.filter((id) => this.visibility[id]));
  /** Largeurs appliquées (px). Nom absorbe le reste ; débordement possible si le conteneur est étroit. */
  widths = $derived<ColumnWidths>(
    computeWidths(this.containerWidth, this.widthOverrides, { visible: this.visibleIds }),
  );
  /** Colonnes masquées (compatibilité sauvegardes / import). */
  hidden = $derived(hiddenFromVisibility(this.visibility));

  #storage: Store | null;
  #timer: ReturnType<typeof setTimeout> | null = null;

  constructor(storage: Store | null = browserStorage()) {
    this.#storage = storage;
    this.#apply(loadColumnsPrefs(storage));
  }

  #apply(p: ColumnsPrefs) {
    this.visibility = p.visibility;
    this.order = p.order;
    this.widthOverrides = p.widthOverrides;
  }

  snapshot(): ColumnsPrefs {
    return {
      visibility: { ...this.visibility },
      order: [...this.order],
      widthOverrides: { ...this.widthOverrides },
    };
  }

  /** Écriture immédiate (annule une écriture différée en attente). */
  save() {
    if (this.#timer) { clearTimeout(this.#timer); this.#timer = null; }
    saveColumnsPrefs(this.snapshot(), this.#storage);
  }

  #saveSoon() {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => { this.#timer = null; this.save(); }, SAVE_DEBOUNCE_MS);
  }

  /** Largeur du conteneur mesurée par le parent (px). Valeur invalide ignorée. */
  setContainerWidth(px: number) {
    if (Number.isFinite(px) && px >= 0) this.containerWidth = px;
  }

  /**
   * Redimensionne une colonne fixe. `deltaPx` = déplacement TOTAL depuis `base` (les largeurs au
   * début du glissement ; défaut : largeurs courantes, donc `deltaPx` incrémental). Nom compense
   * et reste ≥ 180. Sans effet pour Nom. Écriture différée.
   */
  resize(id: ColumnId, deltaPx: number, base: ColumnWidths = this.widths) {
    if (columnDef(id).flex) return;
    const next = resizeColumn(id, deltaPx, base);
    if (next === base) return;
    this.widthOverrides = { ...this.widthOverrides, [id]: Math.round(next[id]) };
    this.#saveSoon();
  }

  /** Affiche / masque une colonne. Refusé (renvoie false) si elle n'est pas masquable (Nom). */
  toggleVisibility(id: ColumnId): boolean {
    if (!columnDef(id).hideable) return false;
    this.visibility = { ...this.visibility, [id]: !this.visibility[id] };
    this.save();
    return true;
  }

  /** Alias historique de `toggleVisibility`. */
  toggle(id: ColumnId) {
    this.toggleVisibility(id);
  }

  /** Déplace une colonne (indices de `order`). Refusé si Nom bougerait de la position 0. */
  reorder(from: number, to: number): boolean {
    const next = reorderColumns(this.order, from, to);
    if (next.every((id, i) => id === this.order[i])) return false;
    this.order = next;
    this.save();
    return true;
  }

  /** Remplace la visibilité par une liste de colonnes masquées (import) : ids invalides ignorés. */
  set(hiddenList: unknown) {
    this.visibility = visibilityFromHidden(Array.isArray(hiddenList) ? hiddenList : []);
    this.save();
  }

  /** Visibilité, ordre et largeurs d'usine, persistés. */
  reset() {
    this.#apply(defaultColumnsPrefs());
    this.save();
  }
}

export const columnsStore = new ColumnsStore();
