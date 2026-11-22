// chartIntro.ts — tracé d'entrée des graphiques des Statistiques : une seule fois par ouverture de la page.
// StatsDashboard appelle `resetChartIntro()` à son initialisation (ouverture de la page) ; chaque graphique demande
// `takeChartIntro(clé)` à la sienne : vrai la première fois, faux ensuite (retour sur un onglet, changement de période).
// Le mouvement lui-même est en CSS (`.chart-reveal`, `.chart-grow-y` dans app.css), soumis aux réglages d'animation.

const played = new Set<string>();

export function resetChartIntro(): void {
  played.clear();
}

export function takeChartIntro(key: string): boolean {
  if (played.has(key)) return false;
  played.add(key);
  return true;
}
