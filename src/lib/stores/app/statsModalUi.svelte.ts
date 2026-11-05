// État d'ouverture de la modale Statistiques (tableau de bord). Store séparé, comme `batchSummaryUi`, pour que le menu,
// la palette, les raccourcis et le registre des fenêtres puissent l'ouvrir sans connaître le composant.

export type StatsTab = "overview" | "quality" | "settings";

export const STATS_TABS: readonly { id: StatsTab; label: string }[] = [
  { id: "overview", label: "Vue d'ensemble" },
  { id: "quality", label: "Qualité" },
  { id: "settings", label: "Réglages et fichiers" },
];

let opened = $state(false);
let tab = $state<StatsTab>("overview");

export const statsModalUi = {
  get opened() { return opened; },
  get tab() { return tab; },
  open(next?: StatsTab) { if (next) tab = next; opened = true; },
  close() { opened = false; },
  setTab(next: StatsTab) { tab = next; },
};
