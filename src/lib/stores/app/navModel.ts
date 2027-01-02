// ─────────────────────────────────────────────────────────────────────────────
// navModel.ts — logique pure de la mémoire de navigation entre deux lancements.
//
// Depuis le refactor « une fenêtre = une section », il n'existe plus d'onglets de section à mémoriser : chaque section
// est son propre `WindowId` (windowsModel.ts) et s'ouvre par son entrée de menu. Il ne reste que quatre états persistés,
// tous INTERNES à UNE fenêtre :
//   - `settingsDiscord`  : vue affichée par la fenêtre Paramètres › Bot Discord (Vue d'ensemble / Encodage / Calendrier / Connexion et accès / Journal) ;
//   - `settingsNotifications` : vue affichée par la fenêtre Paramètres › Notifications et Windows (Messages de l'app / Windows / Alertes de codec) ;
//   - `dashboardPeriod`  : période des fenêtres Statistiques (7 j / 30 j / tout) ;
//   - `statsTab`         : onglet de Statistiques › Encodage (Vue d'ensemble / Qualité / Réglages et fichiers / Machine).
// La dernière section de chaque espace est retenue à part (spaceMemoryModel.ts).
// Chaque valeur sauvegardée est validée contre la liste des identifiants connus : une valeur inconnue (stockage corrompu,
// ancienne version) retombe sur la valeur par défaut. Les anciennes clés (`renaming`, `encoding`, `dashboard`, `settings`)
// ne sont plus lues : leur présence dans un stockage antérieur est ignorée, puis écrasée à la prochaine sauvegarde.
// ─────────────────────────────────────────────────────────────────────────────

export const NAV_KEY = "rencodex.navMemory";

export const NAV_DEFAULTS = {
  dashboardPeriod: "all",
  settingsDiscord: "overview",
  settingsNotifications: "app",
  statsTab: "overview",
};

export type NavState = typeof NAV_DEFAULTS;

/** Identifiants valides par clé. À mettre à jour si une vue ou une période est ajoutée. */
export const NAV_ALLOWED: Record<keyof NavState, readonly string[]> = {
  dashboardPeriod: ["7d", "30d", "all"],
  settingsDiscord: ["overview", "encoding", "calendar", "settings", "journal"],
  settingsNotifications: ["app", "windows", "codec"],
  statsTab: ["overview", "quality", "settings", "machine"],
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
  return out;
}
