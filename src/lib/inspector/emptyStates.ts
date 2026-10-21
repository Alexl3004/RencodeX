// emptyStates.ts — quel état vide l'inspecteur doit-il montrer ? (lot E1). Pur → testable seul.
//
//  none      : aucune cible (cas A) — message propre à l'onglet.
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

export type InspectorEmpty = "none" | "loading" | "error" | "no-tracks";

export const NEEDS_ANALYSIS: readonly InspectorTab[] = ["pistes", "chapitre", "commande", "apercu"];

export const NO_SELECTION_TITLE: Record<InspectorTab, string> = {
  infos: "Sélectionnez un fichier pour voir ses informations",
  pistes: "Sélectionnez un fichier pour voir ses pistes",
  chapitre: "Sélectionnez un fichier pour voir ses chapitres",
  commande: "Sélectionnez un fichier pour voir la commande FFmpeg",
  apercu: "Sélectionnez un fichier pour voir l'aperçu",
  configuration: "Sélectionnez un fichier pour voir sa configuration",
};

export function inspectorEmpty(tab: InspectorTab, targetCount: number, file: AppFile | null): InspectorEmpty | null {
  if (targetCount === 0) return "none";
  if (targetCount > 1 || !file) return null; // multi : chaque onglet a sa vue agrégée
  if (!NEEDS_ANALYSIS.includes(tab)) return null;
  if (file.status === "pending" || file.status === "analysing") return "loading";
  if (file.status === "error" && (file.streams?.length ?? 0) === 0) return "error";
  if (tab === "pistes" && file.status !== "error" && (file.streams?.length ?? 0) === 0) return "no-tracks";
  return null;
}
