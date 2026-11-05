/**
 * Onglet Inspector « Sous-titres » : modèle de vue pur (testable sans rendu Svelte).
 * Décide quel état afficher (désactivé, repos, recherche, résultats, vide, erreur, quota épuisé) et quelles actions
 * sont possibles. Aucun accès au store ni à Tauri : tout vient de `SubtitlesViewInput`.
 */

export type SearchStatus = "idle" | "searching" | "done" | "error" | "quota_exhausted";

export type SubtitlesViewKind = "disabled" | "idle" | "searching" | "empty" | "results" | "error" | "quota_exhausted";

export interface SubtitlesViewInput {
  /** Réglage « Activer la recherche OpenSubtitles ». */
  enabled: boolean;
  /** Clé API, identifiant et mot de passe enregistrés. */
  configured: boolean;
  status: SearchStatus;
  /** Quota épuisé connu (réponse 406 à un téléchargement), même hors recherche. */
  quotaExhausted: boolean;
  /** Résultats après dédoublonnage et filtres. */
  shown: number;
  /** Résultats avant filtres. */
  total: number;
  error: string | null;
  /** « dans 3 h » (déjà formaté) si connu. */
  resetIn: string | null;
  /** Nombre de fichiers ciblés (multi : une recherche par fichier). */
  targetCount: number;
}

export interface SubtitlesView {
  kind: SubtitlesViewKind;
  title: string;
  description: string;
  /** Bouton de recherche : libellé et état. `null` = pas de bouton (recherche en cours, désactivé). */
  search: { label: string; disabled: boolean } | null;
  /** Bouton « Annuler » (recherche en cours). */
  cancel: boolean;
  /** Lien vers Paramètres › OpenSubtitles (désactivé / configuration incomplète). */
  settingsLink: boolean;
  showResults: boolean;
  showFilters: boolean;
  /** Les boutons « Télécharger » sont inactifs (quota épuisé). */
  downloadsDisabled: boolean;
  loader: boolean;
}

export const DISABLED_TEXT = "Recherche désactivée. Activez-la dans Paramètres › OpenSubtitles.";
export const INCOMPLETE_TEXT = "Configuration incomplète : ajoutez une clé API et vos identifiants dans Paramètres › OpenSubtitles.";
export const IDLE_TEXT = "Aucun sous-titre recherché. Cliquez sur « Rechercher » pour interroger OpenSubtitles.";
export const SEARCHING_TEXT = "Recherche dans OpenSubtitles…";
export const EMPTY_TEXT = "Aucun résultat.";
export const QUOTA_NOTE = "Un téléchargement consomme 1 unité de quota, même en cas d'échec. Vérifiez la langue et la release avant de télécharger.";

export const searchLabel = (targetCount: number): string =>
  targetCount > 1 ? `Rechercher des sous-titres (${targetCount})` : "Rechercher des sous-titres";

export function quotaText(resetIn: string | null): string {
  return resetIn ? `Quota épuisé. Réinitialisation : ${resetIn}.` : "Quota épuisé. Réessayez après la remise à zéro du quota.";
}

const base = (): SubtitlesView => ({
  kind: "idle", title: "", description: "", search: null, cancel: false, settingsLink: false,
  showResults: false, showFilters: false, downloadsDisabled: false, loader: false,
});

export function subtitlesView(i: SubtitlesViewInput): SubtitlesView {
  const v = base();
  v.downloadsDisabled = i.quotaExhausted || i.status === "quota_exhausted";

  // Réglage coupé ou incomplet : rien d'autre n'est proposé.
  if (!i.enabled || !i.configured) {
    v.kind = "disabled";
    v.title = !i.enabled ? DISABLED_TEXT : INCOMPLETE_TEXT;
    v.settingsLink = true;
    v.downloadsDisabled = true;
    return v;
  }

  const search = (disabled = false) => ({ label: searchLabel(i.targetCount), disabled });

  switch (i.status) {
    case "searching":
      v.kind = "searching";
      v.title = SEARCHING_TEXT;
      v.loader = true;
      v.cancel = true;
      return v;
    case "error":
      v.kind = "error";
      v.title = i.error ?? "La recherche a échoué.";
      v.search = { label: "Réessayer", disabled: false };
      return v;
    case "quota_exhausted":
      v.kind = "quota_exhausted";
      v.title = quotaText(i.resetIn);
      v.search = search(false);
      v.showResults = i.shown > 0;
      v.showFilters = i.total > 0;
      return v;
    case "done":
      if (i.total === 0) {
        v.kind = "empty";
        v.title = EMPTY_TEXT;
        v.search = search();
        return v;
      }
      v.kind = i.shown > 0 ? "results" : "empty";
      v.title = i.shown > 0 ? "" : "Aucun résultat avec ces filtres.";
      v.showResults = i.shown > 0;
      v.showFilters = true;
      v.search = search();
      return v;
    default: // idle
      v.kind = "idle";
      v.title = i.quotaExhausted ? quotaText(i.resetIn) : IDLE_TEXT;
      v.search = search();
      return v;
  }
}
