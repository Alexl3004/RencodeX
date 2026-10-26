// inspectorModel.ts — logique pure de l'inspecteur : onglets et CIBLES.
//
// Les cibles pilotent les onglets (décision 6) : c'est l'unique endroit où l'on décide
// « de quels fichiers parle l'inspecteur ». Aucun onglet ne doit recalculer cela lui-même.

export const INSPECTOR_TABS = ["infos", "detection", "apercu", "verification", "pistes", "chapitre", "commande", "configuration"] as const;
export type InspectorTab = (typeof INSPECTOR_TABS)[number];

export const DEFAULT_INSPECTOR_TAB: InspectorTab = "pistes";

export const INSPECTOR_TAB_LABELS: Record<InspectorTab, string> = {
  infos: "Infos",
  detection: "Détection",
  apercu: "Nommage", // id historique « apercu » conservé (préférences, raccourcis) ; affiché « Nommage »
  verification: "Vérification",
  pistes: "Pistes",
  chapitre: "Chapitre",
  commande: "Commande",
  configuration: "Configuration",
};

export const isInspectorTab = (v: unknown): v is InspectorTab =>
  INSPECTOR_TABS.includes(v as InspectorTab);

export interface InspectorTargetsInput {
  /** Fichiers prêts cochés (mode sélection). */
  selectedForEncoding: Iterable<string>;
  /** Fichiers non prêts cochés dans le même mode (échec, terminé…). */
  selectedForState: Iterable<string>;
  /** Curseur clavier / dernière ligne focalisée. */
  focusedPath: string | null;
  /**
   * Chemins connus, dans l'ordre de la file. Optionnel : si fourni, le résultat suit cet
   * ordre et écarte les chemins périmés (fichier supprimé). Sinon : ordre d'insertion.
   */
  order?: readonly string[];
}

/**
 * Cibles de l'inspecteur :
 *  - sélection active (encodage ∪ état, non vide) → cette union ;
 *  - sinon le fichier focalisé ;
 *  - sinon rien.
 * `selectedForExtraction` n'est volontairement PAS un paramètre : jamais une cible.
 * Sans doublon. 1 cible = mono, ≥ 2 = multi (voir `inspectorMode`).
 */
export function computeInspectorTargets(input: InspectorTargetsInput): string[] {
  const known = input.order ? new Set(input.order) : null;
  const keep = (p: string) => (known ? known.has(p) : true);

  const union = new Set<string>();
  for (const p of input.selectedForEncoding) if (keep(p)) union.add(p);
  for (const p of input.selectedForState) if (keep(p)) union.add(p);

  if (union.size > 0) {
    return input.order ? input.order.filter((p) => union.has(p)) : [...union];
  }
  const f = input.focusedPath;
  return f && keep(f) ? [f] : [];
}

export type InspectorMode = "empty" | "single" | "multi";

export function inspectorMode(targets: readonly string[]): InspectorMode {
  return targets.length === 0 ? "empty" : targets.length === 1 ? "single" : "multi";
}

/**
 * Onglets affichés selon le statut des fichiers ciblés (liste ordonnée, sous-ensemble de INSPECTOR_TABS).
 *  - aucune cible : tous les onglets (vue fantôme) ;
 *  - Vérification : au moins un fichier terminé (« done ») portant un rapport de vérification ou non — le rapport
 *    n'existe qu'après l'encodage, l'onglet n'a pas de sens avant ;
 *  - Détection : au moins un fichier analysé (ni « pending » ni « analysing »).
 * Les autres onglets restent toujours visibles.
 */
export function visibleInspectorTabs(
  files: readonly { status: string }[],
  targetCount: number,
): readonly InspectorTab[] {
  if (targetCount === 0) return INSPECTOR_TABS;
  return INSPECTOR_TABS.filter((t) => {
    if (t === "verification") return files.some((f) => f.status === "done");
    if (t === "detection") return files.some((f) => f.status !== "pending" && f.status !== "analysing");
    return true;
  });
}
