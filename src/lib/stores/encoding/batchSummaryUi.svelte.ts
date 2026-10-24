// État d'ouverture de la synthèse de fin de lot. Store séparé (comme l'état de la table) pour que
// le footer (ProgressStrip) et le store d'encodage puissent l'ouvrir
// sans se connaître.

let opened = $state(false);

export const batchSummaryUi = {
  get opened() { return opened; },
  open() { opened = true; },
  close() { opened = false; },
};
