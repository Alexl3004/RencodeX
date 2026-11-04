// ─────────────────────────────────────────────────────────────────────────────
// presetsMenuModel.ts — contenu du sous-menu « Encodage › Presets ». Logique pure, testable
// (aucune dépendance Svelte / Tauri / DOM) : MenuBar fournit les presets, l'état du store et le libellé du raccourci.
//
// Ordre = celui de `encoder.allEncodePresets()` (intégrés effectifs, puis personnalisés). La coche suit
// `activePresetId`, mais SEULEMENT en mode « préréglage fixe » (`assignMode === "none"`) : en mode automatique
// (profils / règles) aucun preset fixe n'est actif, une coche serait trompeuse (même règle que l'ancien sélecteur).
// Le binding de « changer de preset » (Ctrl+P par défaut) s'affiche sur l'entrée active.
// ─────────────────────────────────────────────────────────────────────────────

export type AssignMode = "profiles" | "rules" | "none";

export interface PresetMenuSource {
  id: string;
  label: string;
  /** Clé d'icône (`presetIcons.ts`), optionnelle. */
  icon?: string;
}

export interface PresetMenuItem {
  id: string;
  label: string;
  /** Clé d'icône du preset, ou `null` (le composant n'affiche alors rien). */
  iconKey: string | null;
  /** Preset fixe actuellement appliqué : porte la coche ✓. */
  active: boolean;
  /** Raccourci affiché à droite (entrée active uniquement), sinon `null`. */
  hint: string | null;
  /** Ligne d'état « Personnalisé » : cochée, non activable. */
  readOnly?: boolean;
}

/** Libellé de la ligne d'état affichée en tête quand le préréglage global a été modifié à la main (aucun preset actif). */
export const CUSTOM_PRESET_LABEL = "Personnalisé";
export const CUSTOM_PRESET_ID = "__custom__";

export function buildPresetMenuItems(
  presets: readonly PresetMenuSource[],
  activePresetId: string | null,
  assignMode: AssignMode,
  cycleShortcut: string | null,
): PresetMenuItem[] {
  const items = presets.map((p) => {
    const active = assignMode === "none" && activePresetId !== null && p.id === activePresetId;
    return { id: p.id, label: p.label, iconKey: p.icon ?? null, active, hint: active ? cycleShortcut : null };
  });
  // « Custom » (préréglage fixe modifié à la main : `activePresetId` nul) : aucun preset n'est coché, ce qui
  // ressemblait à un menu cassé. On ajoute en tête une ligne d'état « Personnalisé », cochée et en lecture seule.
  const custom = assignMode === "none" && activePresetId === null;
  return custom
    ? [{ id: CUSTOM_PRESET_ID, label: CUSTOM_PRESET_LABEL, iconKey: null, active: true, hint: null, readOnly: true }, ...items]
    : items;
}

/** Valeur courante affichée à droite de « Presets ▸ » : preset actif (ou « Personnalisé »), `null` en mode automatique. */
export function presetsEntryValue(items: readonly PresetMenuItem[]): string | null {
  return items.find((i) => i.active)?.label ?? null;
}

/** Valeur courte du bouton / de l'état vide : « Auto · Profils » en mode automatique, sinon le préréglage actif (ou « Personnalisé »). */
export function presetButtonLabel(assignMode: AssignMode, items: readonly PresetMenuItem[]): string {
  if (assignMode !== "none") return `Auto · ${AUTO_ASSIGN_VALUE[assignMode]}`;
  return presetsEntryValue(items) ?? CUSTOM_PRESET_LABEL;
}

// ─────────────────────────────────────────────────────────────────────────────
// « Attribution automatique ▸ » (lot 3) — sous-sous-menu radio exclusif, calqué sur `encoder.assignMode`.
// Pas de badge sur l'entrée parente (décision validée) : l'état n'est visible que dans le sous-sous-menu.
// « Configurer… » n'existe que pour un mode automatique et ouvre la section correspondante de Préréglages ;
// l'ancre est le titre du SettingGroup (même règle que la palette : texte de la ligne, voir windowsModel).
// ─────────────────────────────────────────────────────────────────────────────

export const AUTO_ASSIGN_LABEL = "Attribution automatique";

/** Titres des groupes de PresetsTab (ContentKindProfiles / AutoPresetRules) : ancres de « Configurer… ». */
export const AUTO_ASSIGN_ANCHORS = {
  profiles: "Profils par type de contenu",
  rules: "Règles selon la source",
} as const;

export interface AutoAssignRadio {
  mode: AssignMode;
  label: string;
  /** Radio coché : exactement un (modes exclusifs). */
  checked: boolean;
}

export interface AutoAssignConfigure {
  label: string;
  /** Ancre de la section à ouvrir dans Préréglages. */
  anchor: string;
}

export interface AutoAssignModel {
  radios: AutoAssignRadio[];
  /** `null` en mode « Aucune » : ni séparateur ni entrée « Configurer… ». */
  configure: AutoAssignConfigure | null;
}

const AUTO_ASSIGN_RADIOS: ReadonlyArray<{ mode: AssignMode; label: string }> = [
  { mode: "none", label: "Aucune" },
  { mode: "profiles", label: "Profils par type de contenu" },
  { mode: "rules", label: "Règles selon la source" },
];

/** Valeur courante affichée à droite de « Attribution automatique ▸ » (version courte des libellés des radios). */
export const AUTO_ASSIGN_VALUE: Readonly<Record<AssignMode, string>> = { none: "Aucune", profiles: "Profils", rules: "Règles" };

export function buildAutoAssignMenu(assignMode: AssignMode): AutoAssignModel {
  const radios = AUTO_ASSIGN_RADIOS.map((r) => ({ ...r, checked: r.mode === assignMode }));
  const configure: AutoAssignConfigure | null =
    assignMode === "profiles"
      ? { label: "Configurer les profils…", anchor: AUTO_ASSIGN_ANCHORS.profiles }
      : assignMode === "rules"
        ? { label: "Configurer les règles…", anchor: AUTO_ASSIGN_ANCHORS.rules }
        : null;
  return { radios, configure };
}

export interface AutoAssignEntry {
  mode: Exclude<AssignMode, "none">;
  /** « Automatique (Profils) » / « Automatique (Règles) ». */
  label: string;
  checked: boolean;
}

/**
 * Entrées « Automatique (…) » placées en tête du menu du bouton Préréglage, avant les préréglages fixes :
 * le mode courant y est coché, comme un préréglage actif (le bouton affiche « Auto · Profils »).
 */
export function autoAssignEntries(assignMode: AssignMode): AutoAssignEntry[] {
  return (["profiles", "rules"] as const).map((mode) => ({
    mode,
    label: `Automatique (${AUTO_ASSIGN_VALUE[mode]})`,
    checked: assignMode === mode,
  }));
}
