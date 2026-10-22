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
  encodingTracks: "languages",
  dashboard: "encodage",
  dashboardPeriod: "all",
  settings: "interface",
  settingsDiscord: "bot",
};

export type NavState = typeof NAV_DEFAULTS;

/** Identifiants valides par clé. À mettre à jour si un sous-onglet est ajouté. */
export const NAV_ALLOWED: Record<keyof NavState, readonly string[]> = {
  renaming: ["tags", "langtags", "template", "format", "team", "groups", "preview"],
  encoding: ["presets", "audio", "subtitles", "tracks", "verify"],
  encodingTracks: ["languages", "defaultAudio", "defaultSubs"],
  dashboard: ["encodage", "historique", "fichiers", "extraction"],
  dashboardPeriod: ["7d", "30d", "all"],
  settings: ["interface", "notifications", "animations", "ffmpeg", "presets", "discord", "transfer", "shortcuts", "about"],
  settingsDiscord: ["bot", "notifs"],
};

/** Anciens onglets Encodage fusionnés dans « Pistes » → sous-onglet équivalent. */
const LEGACY_TRACK_TABS: readonly string[] = ["languages", "defaultAudio", "defaultSubs"];

/** Ancien onglet Encodage fusionné dans « Préréglages » (éditeur : groupe Conteneur). */
const LEGACY_PRESET_TABS: readonly string[] = ["container"];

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
  // Migration : l'ancien onglet « Langues / Audio / Sous-titres par défaut » devient Pistes › sous-onglet.
  const legacy = (parsed as Record<string, unknown>).encoding;
  if (typeof legacy === "string" && LEGACY_TRACK_TABS.includes(legacy)) {
    out.encoding = "tracks";
    out.encodingTracks = legacy;
  }
  if (typeof legacy === "string" && LEGACY_PRESET_TABS.includes(legacy)) {
    out.encoding = "presets";
  }
  return out;
}