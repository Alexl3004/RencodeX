// windowTabs.ts — onglets des pages de réglages : source unique des identifiants et des libellés.
// Les vues de `settings-discord` et de `settings-notifications` sont aussi pilotées par `WindowRequest.sub`.

export interface TabDef { id: string; label: string }

/** Onglets de Paramètres › Apparence. */
export const APPEARANCE_TABS = [
  { id: "theme", label: "Thème" },
  { id: "size", label: "Taille et textes" },
  { id: "queue", label: "File d'attente" },
  { id: "reset", label: "Réinitialisation" },
] as const satisfies readonly TabDef[];
export type AppearanceTabId = (typeof APPEARANCE_TABS)[number]["id"];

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

/** Onglets d'Encodage › Vérification des encodages. */
export const VERIFY_TABS = [
  { id: "checks", label: "Contrôles" },
  { id: "criteria", label: "Tous les critères" },
] as const satisfies readonly TabDef[];
export type VerifyTabId = (typeof VERIFY_TABS)[number]["id"];

/** Onglets de Nommage › Nom de sortie. */
export const TEMPLATE_TABS = [
  { id: "model", label: "Modèle" },
  { id: "formats", label: "Toutes les écritures" },
  { id: "text", label: "Modèle texte" },
] as const satisfies readonly TabDef[];
export type TemplateTabId = (typeof TEMPLATE_TABS)[number]["id"];

/** Onglets de Nommage › Langues. */
export const LANGTAGS_TABS = [
  { id: "rules", label: "Règles" },
  { id: "aliases", label: "Alias de région" },
] as const satisfies readonly TabDef[];
export type LangTagsTabId = (typeof LANGTAGS_TABS)[number]["id"];

/** Onglets de Nommage › Mots exclus. */
export const EXCLUSIONS_TABS = [
  { id: "groups", label: "Groupes" },
  { id: "tags", label: "Tags" },
  { id: "providers", label: "Plateformes" },
  { id: "sources", label: "Sources" },
] as const satisfies readonly TabDef[];
export type ExclusionsTabId = (typeof EXCLUSIONS_TABS)[number]["id"];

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
