// inspectorModel.ts — logique pure de l'inspecteur : onglets et CIBLES.
//
// Les cibles pilotent les onglets (décision 6) : c'est l'unique endroit où l'on décide
// « de quels fichiers parle l'inspecteur ». Aucun onglet ne doit recalculer cela lui-même.

// Ordre d'affichage (et de Ctrl+Tab) : l'onglet de travail (Pistes) en premier, les onglets conditionnels (Détection,
// Vérification) ensuite, puis les onglets « Avancé » (Infos en tête), regroupés en fin de liste.
export const INSPECTOR_TABS = ["pistes", "apercu", "detection", "soustitres", "verification", "infos", "analyse", "chapitre", "commande", "configuration"] as const;
export type InspectorTab = (typeof INSPECTOR_TABS)[number];

export const DEFAULT_INSPECTOR_TAB: InspectorTab = "pistes";

export const INSPECTOR_TAB_LABELS: Record<InspectorTab, string> = {
  infos: "Fichier source",
  analyse: "Fichier source", // réuni avec « infos » ; id gardé pour les préférences enregistrées
  detection: "Détection",
  soustitres: "Sous-titres",
  apercu: "Sortie", // id historique « apercu » conservé (préférences, raccourcis)
  verification: "Vérification",
  pistes: "Pistes",
  chapitre: "Chapitres",
  commande: "Commande FFmpeg",
  configuration: "Paramètres d'encodage",
};

/**
 * Regroupement d'affichage : Infos (fiche technique complète), Chapitre, Commande et Configuration vivent sous UN
 * onglet « Avancé ». Les ids d'onglet (store, raccourcis, préférences) ne changent pas : seul l'affichage regroupe.
 */
export const ADVANCED_TABS = ["infos", "analyse", "chapitre", "commande", "configuration"] as const satisfies readonly InspectorTab[];
export const ADVANCED_GROUP_ID = "avance";
export const ADVANCED_GROUP_LABEL = "Avancé";
export type InspectorNavId = Exclude<InspectorTab, (typeof ADVANCED_TABS)[number]> | typeof ADVANCED_GROUP_ID;

export const isAdvancedTab = (t: InspectorTab): boolean => (ADVANCED_TABS as readonly InspectorTab[]).includes(t);

/** Entrées de la barre d'onglets : les onglets visibles, les « avancés » fondus en une seule entrée (à la place du premier). */
export function inspectorNav(visible: readonly InspectorTab[]): InspectorNavId[] {
  const out: InspectorNavId[] = [];
  let grouped = false;
  for (const t of visible) {
    if (isAdvancedTab(t)) {
      if (!grouped) { out.push(ADVANCED_GROUP_ID); grouped = true; }
    } else {
      out.push(t as InspectorNavId);
    }
  }
  return out;
}

/** Entrée de la barre d'onglets qui porte l'onglet actif. */
export const navIdOf = (t: InspectorTab): InspectorNavId => (isAdvancedTab(t) ? ADVANCED_GROUP_ID : (t as InspectorNavId));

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
    if (t === "detection" || t === "analyse") return files.some((f) => f.status !== "pending" && f.status !== "analysing");
    return true;
  });
}
