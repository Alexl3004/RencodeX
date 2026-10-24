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
