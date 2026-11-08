// encodeGate.ts — pourquoi « Lancer » est indisponible. Pur (sans Svelte, sans Tauri) : partagé par la barre
// d'outils (infobulle du bouton grisé) et la barre d'état (le libellé « Prêt » ne doit pas mentir).

export interface EncodeGateInput {
  encoding: boolean;
  /** Analyse en cours (lot) ou au moins un fichier « analysing ». */
  analysing: boolean;
  fileCount: number;
  /** Fichiers « prêt » (tous, hors sélection : la sélection retombe sur eux quand elle est vide). */
  readyCount: number;
  /** Tous les fichiers de la liste sont déjà encodés. */
  allDone: boolean;
}

/** Raison pour laquelle on ne peut pas lancer, ou `null` si l'encodage est possible. */
export function encodeBlockReason(i: EncodeGateInput): string | null {
  if (i.encoding) return "Encodage en cours";
  if (i.analysing) return "Analyse des fichiers en cours…";
  if (i.fileCount === 0) return "Aucun fichier : ajoutez des fichiers ou un dossier";
  if (i.allDone) return "Tous les fichiers sont déjà encodés";
  if (i.readyCount === 0) return "Aucun fichier prêt à encoder";
  return null;
}
