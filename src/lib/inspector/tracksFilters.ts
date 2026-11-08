// tracksFilters.ts — filtres et tris purs de la liste de pistes (lot B2b-1).
//
// Aucune dépendance Svelte / Tauri / store : tout part de `TrackView[]` (déjà résolu, corrections
// appliquées) et renvoie un NOUVEAU tableau. Rien n'est branché ici ; consommé en B2b-2 / B2b-3.

import type { TrackKind } from "#lib/stores/encoding/trackEdits";
import type { TrackView } from "./tracksModel";

export type TrackFilter = {
  kinds?: TrackKind[];
  langs?: string[];
  warningsOnly?: boolean;
  includedOnly?: boolean;
};

export type TrackSort = {
  key: "id" | "kind" | "lang" | "title";
  direction: "asc" | "desc";
};

/** Aucun filtre : tout passe. */
export const emptyFilter = (): TrackFilter => ({});

/** Tri par défaut : ordre de la source (index de flux croissant). */
export const defaultSort = (): TrackSort => ({ key: "id", direction: "asc" });

/**
 * Ordre de SORTIE : vidéo, audio, sous-titres, chaque type dans l'ordre voulu (`TrackView[]` arrive déjà dans cet
 * ordre ; le tri est stable). C'est l'ordre affiché, pour qu'un déplacement de piste se voie tout de suite.
 */
export const outputSort = (): TrackSort => ({ key: "kind", direction: "asc" });

/** Langue normalisée pour la comparaison : vide ≡ « und » (même règle que `aggregateTracks`). */
const langKey = (lang: string): string => {
  const l = lang.trim().toLowerCase();
  return l === "" ? "und" : l;
};

/**
 * Filtre les pistes. Les critères se combinent en ET ; un critère absent ou vide ne filtre rien.
 *
 * ⚠ Comportement volontairement contre-intuitif : `kinds` filtre les pistes non-vidéo ;
 *   la vidéo n'est jamais filtrée par `kinds`.
 *   - `kinds` défini et non vide → la vidéo est EXCLUE (`TrackKind` = audio | sous-titre) ;
 *   - `kinds` absent ou vide     → tout passe, vidéo comprise.
 * `includedOnly` laisse passer la vidéo (toujours incluse). `langs` s'applique à toutes les pistes,
 * vidéo comprise (« und » et vide sont équivalents).
 */
export function filterTracks(tracks: TrackView[], filter: TrackFilter): TrackView[] {
  const kinds = filter.kinds && filter.kinds.length > 0 ? filter.kinds : null;
  const langs = filter.langs && filter.langs.length > 0 ? new Set(filter.langs.map(langKey)) : null;
  return tracks.filter((t) => {
    if (kinds && (t.kind === "video" || !kinds.includes(t.kind))) return false;
    if (langs && !langs.has(langKey(t.lang))) return false;
    if (filter.warningsOnly && !t.warned) return false;
    if (filter.includedOnly && !t.included) return false;
    return true;
  });
}

const KIND_RANK: Record<TrackView["kind"], number> = { video: 0, audio: 1, subtitle: 2 };

const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

function compareBy(key: TrackSort["key"], a: TrackView, b: TrackView): number {
  switch (key) {
    case "id":
      return a.index - b.index;
    case "kind":
      return KIND_RANK[a.kind] - KIND_RANK[b.kind];
    case "lang":
      // Libellé affiché (ce que l'utilisateur voit dans la colonne), sinon le code.
      return collator.compare(a.langLabel || langKey(a.lang), b.langLabel || langKey(b.lang));
    case "title":
      return collator.compare(a.title, b.title);
  }
}

/**
 * Trie les pistes (copie). Le tri est STABLE : deux pistes égales sur la clé gardent leur ordre
 * d'entrée, en ascendant comme en descendant (la direction inverse la comparaison, pas la liste).
 * Clés : `id` = index de flux ; `kind` = vidéo, audio, sous-titre ; `lang` = libellé de langue ;
 * `title` = titre effectif (insensible à la casse et aux accents, chiffres dans l'ordre numérique).
 */
export function sortTracks(tracks: TrackView[], sort: TrackSort): TrackView[] {
  const dir = sort.direction === "desc" ? -1 : 1;
  return tracks
    .map((t, i) => ({ t, i }))
    .sort((x, y) => dir * compareBy(sort.key, x.t, y.t) || x.i - y.i)
    .map((x) => x.t);
}

/** Filtre puis trie. */
export function applyFilterAndSort(tracks: TrackView[], filter: TrackFilter, sort: TrackSort): TrackView[] {
  return sortTracks(filterTracks(tracks, filter), sort);
}
