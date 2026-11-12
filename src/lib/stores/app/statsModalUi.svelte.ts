// Onglet actif du tableau de bord Statistiques (StatsDashboard), affiché dans Statistiques › Encodage (espace
// Statistiques). La modale qui le portait a été retirée (direction Studio) ; seul l'onglet mémorisé reste ici.

export type StatsTab = "overview" | "quality" | "settings";

export const STATS_TABS: readonly { id: StatsTab; label: string }[] = [
  { id: "overview", label: "Vue d'ensemble" },
  { id: "quality", label: "Qualité" },
  { id: "settings", label: "Réglages et fichiers" },
];

let tab = $state<StatsTab>("overview");

export const statsModalUi = {
  get tab() { return tab; },
  setTab(next: StatsTab) { tab = next; },
};
