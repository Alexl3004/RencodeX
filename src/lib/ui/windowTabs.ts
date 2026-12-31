// windowTabs.ts — onglets internes hérités des fenêtres d'outils à hauteur bornée (lot « internal tabs », partie 2).
// Les sections Préréglages et Nommage s'affichent désormais en place, sur toute la hauteur : plus d'onglets internes
// (une seule page qui défile, ou deux colonnes pour les Exclusions). Restent ici les onglets des Paramètres.
// Source unique des identifiants et libellés : les composants de section les lisent ici, les tests les figent.
//
// Règle de décision (voir CONTEXT.md) : fenêtre > 800 px mesurés → onglets internes ; < 700 px → aucun onglet.
// `settings-discord` n'est PAS dans cette table : ses vues (`DISCORD_TABS`) restent pilotées par
// `WindowRequest.sub` (contrat du lot 1/3) et la garde « modifications du bot non sauvegardées ».

export interface TabDef { id: string; label: string }

export const WINDOW_TABS = {
  "settings-appearance": [
    { id: "theme", label: "Thème" },
    { id: "interface", label: "Interface" },
    { id: "reset", label: "Réinitialisation" },
  ],
  // Raccourcis : une seule liste, découpée par groupe en onglets.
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
  { id: "overview", label: "Vue d'ensemble" },
  { id: "encoding", label: "Encodage" },
  { id: "calendar", label: "Calendrier" },
  { id: "settings", label: "Réglages" },
] as const satisfies readonly TabDef[];

/** Onglets de Paramètres › Détection. */
export const DETECTION_TABS = [
  { id: "overview", label: "Vue d'ensemble" },
  { id: "kept", label: "Recherches gardées" },
  { id: "requests", label: "Requêtes" },
] as const satisfies readonly TabDef[];
export type DetectionTabId = (typeof DETECTION_TABS)[number]["id"];

/** Onglets d'Encodage › Rangement. */
export const LIBRARY_TABS = [
  { id: "overview", label: "Vue d'ensemble" },
  { id: "types", label: "Types de contenu" },
  { id: "cases", label: "Cas particuliers" },
] as const satisfies readonly TabDef[];
export type LibraryTabId = (typeof LIBRARY_TABS)[number]["id"];

/** Onglets affichés dans Paramètres › Notifications : les vues « windows » et « codec » partagent le second. */
export const NOTIFICATIONS_PAGES = [
  { id: "app", label: "Dans l'application" },
  { id: "windows", label: "Windows et codecs" },
] as const satisfies readonly TabDef[];
export type NotificationsPageId = (typeof NOTIFICATIONS_PAGES)[number]["id"];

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
