// ─────────────────────────────────────────────────────────────────────────────
// navModel.ts — logique pure de la mémorisation des sous-onglets entre deux
// lancements. Chaque valeur sauvegardée est validée contre la liste des
// identifiants connus : une valeur inconnue (onglet supprimé dans une version
// ultérieure, stockage corrompu) retombe sur la valeur par défaut.
// ─────────────────────────────────────────────────────────────────────────────

import type { WindowId } from "./windowsModel";

export const NAV_KEY = "rencodex.navMemory";

export const NAV_DEFAULTS = {
  renaming: "template",
  encoding: "presets",
  dashboard: "encodage",
  dashboardPeriod: "all",
  settings: "appearance",
  settingsDiscord: "bot",
};

export type NavState = typeof NAV_DEFAULTS;

/** Identifiants valides par clé. À mettre à jour si un sous-onglet est ajouté. */
export const NAV_ALLOWED: Record<keyof NavState, readonly string[]> = {
  renaming: ["langtags", "template", "format", "groups", "preview"],
  encoding: ["presets", "audio", "verify"],
  dashboard: ["encodage", "historique", "fichiers", "extraction"],
  dashboardPeriod: ["7d", "30d", "all"],
  settings: ["appearance", "notifications", "ffmpeg", "presets", "discord", "transfer", "shortcuts"],
  settingsDiscord: ["bot", "notifs"],
};

/**
 * Anciens identifiants de sous-onglets → onglet qui les contient aujourd'hui.
 * Table unique, appliquée à une valeur sauvegardée absente de NAV_ALLOWED. Les chaînes
 * historiques sont aplaties (ex. « languages » → ancien « tracks » → « presets »), donc
 * `restoreNav` est idempotent : relire sa propre sortie ne change rien.
 *
 * Renommage : « tags » (ordre des tags) est un groupe de Template, « team » (Groupe) un groupe de Format.
 * Encodage : Conteneur, Sous-titres et Pistes (Langues / Audio par défaut / Sous-titres par défaut) sont
 * des groupes de l'éditeur de préréglage.
 * Paramètres : « interface » et « animations » ont fusionné dans « appearance » (Apparence) ; « about » a quitté
 * Paramètres (fenêtre « À propos » du menu Aide) : une ancienne valeur retombe sur « appearance ».
 */
export const NAV_LEGACY: { [K in keyof NavState]?: Readonly<Record<string, string>> } = {
  renaming: { tags: "template", team: "format" },
  encoding: {
    container: "presets",
    subtitles: "presets",
    tracks: "presets",
    languages: "presets",
    defaultAudio: "presets",
    defaultSubs: "presets",
  },
  settings: { interface: "appearance", animations: "appearance", about: "appearance" },
};

export function restoreNav(
  raw: string | null,
  defaults: NavState = NAV_DEFAULTS,
  allowed: Record<keyof NavState, readonly string[]> = NAV_ALLOWED,
): NavState {
  const out: NavState = { ...defaults };
  if (!raw) return out;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return out; }
  if (typeof parsed !== "object" || parsed === null) return out;
  for (const key of Object.keys(defaults) as (keyof NavState)[]) {
    const v = (parsed as Record<string, unknown>)[key];
    if (typeof v === "string" && allowed[key].includes(v)) out[key] = v;
  }
  // Migration : un ancien identifiant (onglet supprimé ou fusionné) → son nouvel emplacement.
  const obj = parsed as Record<string, unknown>;
  for (const key of Object.keys(NAV_LEGACY) as (keyof NavState)[]) {
    const v = obj[key];
    const target = typeof v === "string" ? NAV_LEGACY[key]?.[v] : undefined;
    if (target && allowed[key].includes(target)) out[key] = target;
  }
  return out;
}

// ─── Table WindowId de section → ancien onglet interne (TRANSITOIRE, plus lue par l'interface) ─────────────
//
// Depuis le 2/3, chaque fenêtre est son propre wrapper : plus aucune page ne lit `navMemory` pour choisir son onglet de
// départ et AppWindow n'écrit plus rien. La table reste uniquement parce que la recherche (prompt 2b) et les tests
// d'index s'appuient encore sur les ids d'onglet de NAV_ALLOWED. À supprimer avec `NAV_ALLOWED`/`NAV_LEGACY` (3/3).

export interface SectionTab {
  /** Clé de `navMemory` portant l'onglet. */
  key: keyof NavState;
  /** Valeur de `NAV_ALLOWED[key]`. */
  tab: string;
}

export const SECTION_TAB: Readonly<Partial<Record<WindowId, SectionTab>>> = {
  "encoding-presets":       { key: "encoding",  tab: "presets" },
  "encoding-audio":         { key: "encoding",  tab: "audio" },
  "encoding-verify":        { key: "encoding",  tab: "verify" },
  "renaming-template":      { key: "renaming",  tab: "template" },
  "renaming-langtags":      { key: "renaming",  tab: "langtags" },
  "renaming-format-team":   { key: "renaming",  tab: "format" },
  "renaming-exclusions":    { key: "renaming",  tab: "groups" },
  "renaming-preview":       { key: "renaming",  tab: "preview" },
  "stats-encoding":         { key: "dashboard", tab: "encodage" },
  "stats-extraction":       { key: "dashboard", tab: "extraction" },
  "stats-history":          { key: "dashboard", tab: "historique" },
  "stats-files":            { key: "dashboard", tab: "fichiers" },
  "settings-appearance":    { key: "settings",  tab: "appearance" },
  "settings-notifications": { key: "settings",  tab: "notifications" },
  "settings-ffmpeg":        { key: "settings",  tab: "ffmpeg" },
  "settings-paths":         { key: "settings",  tab: "presets" },
  "settings-shortcuts":     { key: "settings",  tab: "shortcuts" },
  "settings-discord":       { key: "settings",  tab: "discord" },
  "settings-transfer":      { key: "settings",  tab: "transfer" },
};

/** Fenêtre de section qui porte l'onglet `tab` de `navMemory[key]` (sens inverse de `SECTION_TAB`). */
export function windowForTab(key: keyof NavState, tab: string, table: Readonly<Partial<Record<WindowId, SectionTab>>> = SECTION_TAB): WindowId | undefined {
  for (const [id, t] of Object.entries(table) as [WindowId, SectionTab][]) {
    if (t.key === key && t.tab === tab) return id;
  }
  return undefined;
}
