// windowTabs.ts — onglets internes hérités des fenêtres d'outils à hauteur bornée (lot « internal tabs », partie 2).
// Les sections Préréglages et Nommage s'affichent désormais en place, sur toute la hauteur : plus d'onglets internes
// (une seule page qui défile, ou deux colonnes pour les Exclusions). Restent ici les onglets des Paramètres.
// Source unique des identifiants et libellés : les composants de section les lisent ici, les tests les figent.
//
// Règle de décision (voir CONTEXT.md) : fenêtre > 800 px mesurés → onglets internes ; < 700 px → aucun onglet.
// `settings-discord` n'est PAS dans cette table : ses deux vues (Connexion / Notifications) restent pilotées par
// `WindowRequest.sub` (contrat du lot 1/3) et la garde « modifications du bot non sauvegardées ».

export interface TabDef { id: string; label: string }

export const WINDOW_TABS = {
  // Détection : réglages (activation, clé, cache, mesure) / historique des requêtes de la session.
  "settings-detection": [
    { id: "settings", label: "Réglages" },
    { id: "history", label: "Historique" },
  ],
  "settings-appearance": [
    { id: "theme", label: "Thème" },
    { id: "interface", label: "Interface" },
    { id: "motion", label: "Animations" },
    { id: "reset", label: "Réinitialisation" },
  ],
  // Raccourcis : une seule liste de 39 raccourcis en 6 groupes → 5 onglets (groupe → onglet : `shortcutsTabs.ts`).
  // « Encodage » a son propre onglet : le fondre dans « Sélection clavier » (7 + 4 lignes) dépasse le plafond de 653 px.
  "settings-shortcuts": [
    { id: "nav", label: "Navigation et interface" },
    { id: "files", label: "Fichiers" },
    { id: "encoding", label: "Encodage" },
    { id: "keyboard", label: "Sélection clavier" },
    { id: "inspector", label: "Inspecteur" },
  ],
} as const satisfies Record<string, readonly TabDef[]>;


export type TabbedWindowId = keyof typeof WINDOW_TABS;

/**
 * Raccourcis, filtre actif : les onglets disparaissent au profit d'UN seul onglet « Résultats filtrés » (toutes les
 * correspondances, tous groupes confondus). Il n'est pas dans `WINDOW_TABS` : il n'existe que pendant le filtre.
 */
export const SHORTCUTS_FILTER_TAB = { id: "results", label: "Résultats filtrés" } as const satisfies TabDef;

/** Onglets de Paramètres › Bot Discord (valeurs de `NAV_ALLOWED.settingsDiscord`). */
export const DISCORD_TABS = [
  { id: "bot", label: "Connexion" },
  { id: "notifs", label: "Notifications" },
] as const satisfies readonly TabDef[];

/** Vues de Paramètres › Notifications (valeurs de `NAV_ALLOWED.settingsNotifications`). */
export const NOTIFICATIONS_TABS = [
  { id: "app", label: "Application" },
  { id: "windows", label: "Windows" },
  { id: "codec", label: "Alertes codec" },
] as const satisfies readonly TabDef[];

/** Identifiant d'un onglet : tape les `id` pour ne pas dériver d'une chaîne libre. */
export type TabIdOf<W extends TabbedWindowId> = (typeof WINDOW_TABS)[W][number]["id"];

/** Libellé d'un onglet (jamais écrit en dur dans les composants). */
export function tabLabel(win: TabbedWindowId, id: string): string {
  const t = (WINDOW_TABS[win] as readonly TabDef[]).find((x) => x.id === id);
  if (!t) throw new Error(`onglet inconnu : ${win}/${id}`);
  return t.label;
}
