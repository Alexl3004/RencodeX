// columns.store.svelte.ts — état des colonnes du tableau de fichiers : visibilité, ordre,
// largeurs fixes mémorisées (px) et largeurs calculées pour le conteneur courant.
// Persisté sous `rencodex.fileTable.v2` (voir `columnsPrefs.ts`).
//
// Partagé entre FileTable, l'import de configuration, les sauvegardes et la remise à zéro.
// L'API historique (`hidden`, `toggle`, `set`) est conservée pour ces consommateurs.

import { columnDef, type ColumnId } from "./columns";
import { computeWidths, fitWidths, resizeColumn, resizeFitted, totalWidth, type ColumnWidths } from "./columnWidths";
import {
  defaultColumnsPrefs, hiddenFromVisibility, loadColumnsPrefs, reorderColumns, saveColumnsPrefs,
  visibilityFromHidden, type ColumnsPrefs,
} from "./columnsPrefs";

type Store = Pick<Storage, "getItem" | "setItem">;
const browserStorage = (): Store | null => (typeof localStorage !== "undefined" ? localStorage : null);

/** Délai d'écriture après un redimensionnement : le glisser émet un delta à chaque mouvement. */
const SAVE_DEBOUNCE_MS = 200;
/** Colonne vide de fin (menu des colonnes) : réservée à droite, hors du partage. */
export const FILLER_PX = 32;

export class ColumnsStore {
  visibility = $state<Record<ColumnId, boolean>>(defaultColumnsPrefs().visibility);
  order = $state<ColumnId[]>(defaultColumnsPrefs().order);
  /** Largeurs (px) des colonnes redimensionnées à la main (Nom comprise). */
  widthOverrides = $state<Partial<Record<ColumnId, number>>>({});
  /** Largeur utile du conteneur (px), fournie par le parent. 0 = pas encore mesurée. */
  containerWidth = $state(0);

  /** Colonnes affichées, dans l'ordre. */
  visibleIds = $derived(this.order.filter((id) => this.visibility[id]));
  /** Largeurs appliquées (px) : override ou défaut, colonne par colonne. */
  widths = $derived<ColumnWidths>(computeWidths(this.widthOverrides));
  /** Largeurs ajustées (px) : les colonnes affichées remplissent exactement la zone utile (moins la colonne de fin). */
  fitted = $derived<ColumnWidths>(
    fitWidths(this.widths, this.visibleIds, this.containerWidth - FILLER_PX),
  );
  /** Largeur de la table (somme des colonnes affichées). */
  tableWidth = $derived(totalWidth(this.widths, this.visibleIds));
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
   * Redimensionne une colonne. `deltaPx` = déplacement TOTAL depuis `base` (les largeurs au début du
   * glissement ; défaut : largeurs courantes, donc `deltaPx` incrémental). Les autres colonnes ne
   * bougent pas (elles se décalent). Écriture différée.
   */
  resize(id: ColumnId, deltaPx: number, base: ColumnWidths = this.widths) {
    const next = resizeColumn(id, deltaPx, base);
    if (next === base) return;
    this.widthOverrides = { ...this.widthOverrides, [id]: Math.round(next[id]) };
    this.#saveSoon();
  }

  /**
   * Redimensionnement à largeur totale constante (la colonne voisine compense). `base` = largeurs
   * ajustées au début du geste. Mémorise les largeurs ajustées de TOUTES les colonnes affichées
   * (même échelle → le prorata reste cohérent quand la fenêtre change).
   */
  resizeFit(id: ColumnId, deltaPx: number, base: ColumnWidths = this.fitted) {
    const next = resizeFitted(id, deltaPx, base, this.visibleIds);
    if (next === base) return;
    const o = { ...this.widthOverrides };
    for (const v of this.visibleIds) o[v] = Math.round(next[v]);
    this.widthOverrides = o;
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
