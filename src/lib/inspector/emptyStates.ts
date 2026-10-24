// emptyStates.ts — quel état vide l'inspecteur doit-il montrer ? (lot E1). Pur → testable seul.
//
//  ghost     : aucune cible (cas A) — l'onglet courant est rendu en « fantôme » (structure réelle, valeurs « — », inerte) ;
//              l'invite unique « Sélectionnez un fichier » reste dans l'en-tête.
//  loading   : fichier en attente / en cours d'analyse (cas B).
//  error     : erreur d'analyse, aucune piste lue (cas B).
//  no-tracks : fichier prêt mais sans aucune piste (cas C, onglet Pistes).
//  null      : l'onglet gère lui-même son contenu.
//
// Cas B limité aux onglets qui ont besoin de l'analyse : Infos (métadonnées toujours lisibles) et Configuration
// (le préréglage reste applicable avant analyse) ne sont jamais remplacés. Un fichier en cours d'ENCODAGE garde
// son contenu (toujours valide) : les onglets l'indiquent déjà (statut, bandeaux « non modifiable »).

import type { AppFile } from "$lib/stores/types";
import type { InspectorTab } from "./inspectorModel";

export type InspectorEmpty = "ghost" | "loading" | "error" | "no-tracks";

export const NEEDS_ANALYSIS: readonly InspectorTab[] = ["pistes", "chapitre", "commande", "apercu"];

export function inspectorEmpty(tab: InspectorTab, targetCount: number, file: AppFile | null): InspectorEmpty | null {
  if (targetCount === 0) return "ghost";
  if (targetCount > 1 || !file) return null; // multi : chaque onglet a sa vue agrégée
  if (!NEEDS_ANALYSIS.includes(tab)) return null;
  if (file.status === "pending" || file.status === "analysing") return "loading";
  if (file.status === "error" && (file.streams?.length ?? 0) === 0) return "error";
  if (tab === "pistes" && file.status !== "error" && (file.streams?.length ?? 0) === 0) return "no-tracks";
  return null;
}
