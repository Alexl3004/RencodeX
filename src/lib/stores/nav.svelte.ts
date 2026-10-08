// ─────────────────────────────────────────────────────────────────────────────
// nav.svelte.ts — mémorise le sous-onglet actif de chaque page.
//
// Les pages (Renommage, Encodage, Stats, Paramètres) sont démontées quand on
// change d'onglet principal ({#if activeTab === ...}). Leur état local était donc
// réinitialisé à chaque retour. Ce store vit hors des composants : il survit
// au démontage et permet de retrouver le dernier sous-onglet ouvert.
// ─────────────────────────────────────────────────────────────────────────────

export const navMemory = $state({
  renaming: "tags",
  encoding: "presets",
  dashboard: "encodage",
  dashboardPeriod: "all",
  settings: "interface",
  settingsDiscord: "bot",
});