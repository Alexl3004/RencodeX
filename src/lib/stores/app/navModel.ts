// ─────────────────────────────────────────────────────────────────────────────
// navModel.ts — logique pure de la mémorisation des sous-onglets entre deux
// lancements. Chaque valeur sauvegardée est validée contre la liste des
// identifiants connus : une valeur inconnue (onglet supprimé dans une version
// ultérieure, stockage corrompu) retombe sur la valeur par défaut.
// ─────────────────────────────────────────────────────────────────────────────

export const NAV_KEY = "rencodex.navMemory";

export const NAV_DEFAULTS = {
  renaming: "tags",
  encoding: "presets",
  dashboard: "encodage",
  dashboardPeriod: "all",
  settings: "interface",
  settingsDiscord: "bot",
};

export type NavState = typeof NAV_DEFAULTS;

/** Identifiants valides par clé. À mettre à jour si un sous-onglet est ajouté. */
export const NAV_ALLOWED: Record<keyof NavState, readonly string[]> = {
  renaming: ["tags", "langtags", "template", "format", "team", "groups", "preview"],
  encoding: ["presets", "video", "audio", "container", "subtitles", "languages", "defaultAudio", "defaultSubs"],
  dashboard: ["encodage", "historique", "fichiers", "extraction"],
  dashboardPeriod: ["7d", "30d", "all"],
  settings: ["interface", "navigation", "animations", "notifications", "ffmpeg", "presets", "discord", "env", "transfer", "shortcuts", "about"],
  settingsDiscord: ["bot", "notifs"],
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