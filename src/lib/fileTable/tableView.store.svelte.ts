// tableView.store.svelte.ts — tri, groupement et filtres de la liste de fichiers.
// Partagé entre FileTable, l'export / import de configuration, les sauvegardes et la
// remise à zéro.
//
// FileTable écrit directement `sort` et `groupBy` (sauvegarde différée de son côté) ; `set()` et `reset()` persistent
// tout de suite, car ils peuvent s'exécuter alors que le tableau n'est pas affiché.

import { DEFAULT_GROUP_BY, FACET_ALL, type GroupBy, type SortState, type StatusFilter } from "./sortFilter";
import {
  defaultTablePrefs, loadTablePrefs, purgeLegacyColumnsPrefs, sanitizeTablePrefs, saveTablePrefs, type TablePrefs,
} from "./tablePrefs";

/** Filtres du tableau (recherche, statut, codec, résolution, préréglage). */
export interface TableFilters {
  text: string;
  status: StatusFilter;
  codec: string;
  resolution: string;
  preset: string;
}

export function defaultTableFilters(): TableFilters {
  return { text: "", status: "all", codec: FACET_ALL, resolution: FACET_ALL, preset: FACET_ALL };
}

class TableViewStore {
  sort = $state<SortState>({ key: null, dir: "asc" });
  /** Groupement choisi (persisté). Le groupement appliqué peut retomber sur « none » sans métadonnées de série. */
  groupBy = $state<GroupBy>(DEFAULT_GROUP_BY);
  /**
   * Clés (`FileGroup.key`) des groupes repliés. EN MÉMOIRE seulement, comme les filtres : survit au changement
   * d'onglet, pas au redémarrage, et ne fait pas partie de `snapshot()`.
   */
  collapsed = $state<string[]>([]);
  /**
   * Filtres appliqués. Gardés EN MÉMOIRE seulement : ils survivent au changement d'onglet (le
   * tableau est démonté / remonté), mais pas au redémarrage — ils ne font volontairement pas
   * partie de `snapshot()` (ni de la sauvegarde, de l'export ou de l'import de configuration).
   */
  filters = $state<TableFilters>(defaultTableFilters());
  /**
   * Œuvre affichée seule (clé `workKeyOf`, colonne Vues › Œuvres), `null` = toutes. En mémoire, comme les filtres.
   * Un clic sur l'œuvre l'isole, un second clic (ou « Tous les fichiers ») rend la vue complète.
   */
  work = $state<string | null>(null);

  /** Isole l'œuvre, ou rend la vue complète si elle l'était déjà. */
  toggleWork(key: string) {
    this.work = this.work === key ? null : key;
  }

  constructor() {
    purgeLegacyColumnsPrefs(); // ancienne clé des colonnes (v2) : supprimée sans erreur si absente
    const p = loadTablePrefs();
    this.sort = p.sort;
    this.groupBy = p.groupBy;
  }

  /** Copie détachée de l'état (export, sauvegarde). */
  snapshot(): TablePrefs {
    return { sort: { ...this.sort }, groupBy: this.groupBy };
  }

  save() {
    saveTablePrefs(this.snapshot());
  }

  /** Remplace l'état (import) : valeurs invalides ignorées, puis persisté. */
  set(raw: unknown) {
    const p = sanitizeTablePrefs(raw);
    this.sort = p.sort;
    this.groupBy = p.groupBy;
    this.save();
  }

  /** Replie / déplie un groupe. */
  toggleCollapsed(key: string) {
    this.collapsed = this.collapsed.includes(key) ? this.collapsed.filter((k) => k !== key) : [...this.collapsed, key];
  }

  /** Replie exactement ces groupes (les autres sont dépliés) : « Tout replier » / « Tout déplier ». */
  setCollapsed(keys: readonly string[]) {
    this.collapsed = [...keys];
  }

  /** Retire tous les filtres (en mémoire). */
  resetFilters() {
    this.filters = defaultTableFilters();
    this.work = null;
  }

  /** Tri et groupement d'usine, persistés (les groupes repliés sont aussi dépliés). */
  reset() {
    this.collapsed = [];
    this.set(defaultTablePrefs());
  }
}

export const tableView = new TableViewStore();
