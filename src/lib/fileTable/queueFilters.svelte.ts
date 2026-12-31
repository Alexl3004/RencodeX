// queueFilters.svelte.ts — filtres de la file (recherche, statut, codec, résolution, préréglage), partagés entre la file
// (FileTable, qui filtre la liste) et sa barre (QueueBar, qui les règle). Relus depuis `tableView.filters` à la création :
// le tableau est démonté au changement d'onglet, ils ne doivent pas revenir à « Tous ». FileTable les recopie dans le
// store dès qu'ils changent ; en mémoire seulement, ils repartent à zéro au lancement suivant.

import { tableView } from "#lib/fileTable/tableView.store.svelte";
import { FACET_ALL, type StatusFilter } from "#lib/fileTable/sortFilter";
import { CODEC_LABELS, RESOLUTION_LABELS } from "#lib/stores/encoding/autoPreset";

export type FacetKey = "codec" | "resolution" | "preset";

export const STATUS_FILTER_LABELS: Record<string, string> = {
  ready: "Prêt", queued: "En file", encoding: "En cours", done: "Terminé",
  check: "À vérifier", skipped: "Ignoré", cancelled: "Annulé", error: "Erreur",
};
export const codecLabel = (c: string) => CODEC_LABELS[c as keyof typeof CODEC_LABELS] ?? c.toUpperCase();
export const resolutionLabel = (r: string) => RESOLUTION_LABELS[r as keyof typeof RESOLUTION_LABELS] ?? r;

export class QueueFilters {
  text = $state(tableView.filters.text);
  status = $state<StatusFilter>(tableView.filters.status);
  codec = $state<string>(tableView.filters.codec);
  resolution = $state<string>(tableView.filters.resolution);
  preset = $state<string>(tableView.filters.preset);

  /** Nombre de filtres codec / résolution / préréglage actifs. */
  get facetCount(): number {
    return (this.codec !== FACET_ALL ? 1 : 0) + (this.resolution !== FACET_ALL ? 1 : 0) + (this.preset !== FACET_ALL ? 1 : 0);
  }
  get facetActive(): boolean { return this.facetCount > 0; }
  /** Un filtre quelconque (recherche, statut ou facette) est posé. */
  get any(): boolean { return !!this.text || this.status !== "all" || this.facetActive; }

  /** Recliquer la valeur active la retire. */
  setFacet(key: FacetKey, value: string) {
    if (key === "codec") this.codec = this.codec === value ? FACET_ALL : value;
    else if (key === "resolution") this.resolution = this.resolution === value ? FACET_ALL : value;
    else this.preset = this.preset === value ? FACET_ALL : value;
  }
  resetFacets() {
    this.codec = FACET_ALL;
    this.resolution = FACET_ALL;
    this.preset = FACET_ALL;
  }
  /** Vide recherche + filtres de statut et de facettes (sans toucher au tri). */
  clear() {
    this.text = "";
    this.status = "all";
    tableView.work = null;
    this.resetFacets();
  }
  /** Copie à recopier dans `tableView.filters`. */
  snapshot() {
    return { text: this.text, status: this.status, codec: this.codec, resolution: this.resolution, preset: this.preset };
  }
}
