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
  "renaming-langtags": [
    { id: "rules", label: "Aperçu et règles" },
    { id: "aliases", label: "Alias" },
  ],
  "renaming-format-team": [
    { id: "format", label: "Format" },
    { id: "quality", label: "Qualité et source" },
    { id: "team", label: "Team" },
  ],
  "renaming-preview": [
    { id: "test", label: "Test" },
    { id: "names", label: "Noms générés" },
  ],
  "settings-appearance": [
    { id: "theme", label: "Thème" },
    { id: "interface", label: "Interface" },
    { id: "motion", label: "Animations" },
    { id: "reset", label: "Réinitialisation" },
  ],
  "settings-transfer": [
    { id: "export", label: "Exporter" },
    { id: "import", label: "Importer" },
  ],
} as const satisfies Record<string, readonly TabDef[]>;

export type TabbedWindowId = keyof typeof WINDOW_TABS;

/** Onglets de Paramètres › Discord (valeurs de `NAV_ALLOWED.settingsDiscord`). */
export const DISCORD_TABS = [
  { id: "bot", label: "Connexion" },
  { id: "notifs", label: "Notifications" },
] as const satisfies readonly TabDef[];

/** Identifiant d'un onglet : tape les `id` pour ne pas dériver d'une chaîne libre. */
export type TabIdOf<W extends TabbedWindowId> = (typeof WINDOW_TABS)[W][number]["id"];

/** Libellé d'un onglet (jamais écrit en dur dans les composants). */
export function tabLabel(win: TabbedWindowId, id: string): string {
  const t = (WINDOW_TABS[win] as readonly TabDef[]).find((x) => x.id === id);
  if (!t) throw new Error(`onglet inconnu : ${win}/${id}`);
  return t.label;
}
