// windowTabs.ts — onglets internes des fenêtres d'outils « structurellement longues » (lot « internal tabs », partie 2).
// Source unique des identifiants et libellés : les composants de section les lisent ici, les tests les figent.
//
// Règle de décision (voir CONTEXT.md) : fenêtre > 800 px mesurés → onglets internes ; < 700 px → aucun onglet.
// `settings-discord` n'est PAS dans cette table : ses deux vues (Connexion / Notifications) restent pilotées par
// `WindowRequest.sub` (contrat du lot 1/3) et la garde « modifications du bot non sauvegardées ».

export interface TabDef { id: string; label: string }

export const WINDOW_TABS = {
  "encoding-verify": [
    { id: "check", label: "Contrôle" },
    { id: "size", label: "Taille et source" },
  ],
  // Préréglages, vue LISTE compacte (lot 3) : 2 onglets, pas d'onglet « Actuel » (le preset sélectionné porte une coche ✓).
  // La vue éditeur a ses propres onglets : PRESET_EDITOR_TABS.
  "encoding-presets": [
    { id: "mods", label: "Modifications" },
    { id: "compare", label: "Comparaison" },
  ],
  "renaming-langtags": [
    { id: "rules", label: "Aperçu et règles" },
    { id: "aliases", label: "Alias" },
  ],
  "renaming-format-team": [
    { id: "format", label: "Format" },
    { id: "quality", label: "Qualité et source" },
    { id: "team", label: "Team" },
  ],
  // Exclusions : un onglet par type d'élément (un seul ExclusionList / SourceList affiché à la fois).
  "renaming-exclusions": [
    { id: "groups", label: "Groupes" },
    { id: "tags", label: "Tags" },
    { id: "providers", label: "Providers" },
    { id: "sources", label: "Sources" },
  ],
  "renaming-preview": [
    { id: "test", label: "Test" },
    { id: "names", label: "Noms générés" },
  ],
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

/**
 * Préréglages, vue ÉDITEUR (affichée à la place de la liste) : 9 onglets. « Qualité » est masqué en mode copie.
 * Conteneur y est scindé (Format / Métadonnées) et Audio par défaut aussi (règles / démarrage) : chacun dépasse seul le plafond de 653 px.
 */
export const PRESET_EDITOR_TABS = [
  { id: "general", label: "Général" },
  { id: "video", label: "Vidéo & audio" },
  { id: "quality", label: "Qualité" },
  { id: "format", label: "Format" },
  { id: "metadata", label: "Métadonnées" },
  { id: "tracks", label: "Pistes" },
  { id: "audiorules", label: "Audio : règles" },
  { id: "audiostart", label: "Audio : démarrage" },
  { id: "subs", label: "Sous-titres" },
] as const satisfies readonly TabDef[];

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
