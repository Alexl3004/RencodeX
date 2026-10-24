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
}

export function buildPresetMenuItems(
  presets: readonly PresetMenuSource[],
  activePresetId: string | null,
  assignMode: AssignMode,
  cycleShortcut: string | null,
): PresetMenuItem[] {
  return presets.map((p) => {
    const active = assignMode === "none" && activePresetId !== null && p.id === activePresetId;
    return { id: p.id, label: p.label, iconKey: p.icon ?? null, active, hint: active ? cycleShortcut : null };
  });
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
