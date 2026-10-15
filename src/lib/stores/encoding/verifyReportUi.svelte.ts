// État du rapport de vérification détaillé : un seul fichier ouvert à la fois.
// Store séparé pour que le badge de la table, le menu contextuel et le résumé de fin
// d'encodage (ProgressStrip) puissent tous l'ouvrir sans se connaître.

let path = $state<string | null>(null);

export const verifyReportUi = {
  get path() { return path; },
  open(p: string) { path = p; },
  close() { path = null; },
};
