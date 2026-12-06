// ─────────────────────────────────────────────────────────────────────────────
// presetsMenuModel.ts — contenu du sous-menu « Encodage › Presets » et du choix du mode d'attribution. Logique pure,
// testable (aucune dépendance Svelte / Tauri / DOM) : MenuBar fournit les préréglages, l'état du store et le libellé du raccourci.
//
// Deux réglages INDÉPENDANTS :
//  · le préréglage global (`activePresetId`) : la liste des préréglages le choisit, quel que soit le mode ; il sert à
//    tous les fichiers en mode « un seul préréglage », et au « Sinon » des règles quand celui-ci le suit ;
//  · le mode d'attribution (« Un seul préréglage » / « Selon des règles ») : seuls ses deux choix le changent.
// Ordre = celui de `encoder.allEncodePresets()` (intégrés effectifs, puis personnalisés). La coche suit
// `activePresetId` ; le binding de « changer de preset » (Ctrl+P par défaut) s'affiche sur l'entrée active.
// ─────────────────────────────────────────────────────────────────────────────

export type AssignMode = "rules" | "none";

export interface PresetMenuSource {
  id: string;
  label: string;
  /** Clé d'icône (`presetIcons.ts`), optionnelle. */
  icon?: string;
}

export interface PresetMenuItem {
  id: string;
  label: string;
  /** Clé d'icône du préréglage, ou `null` (le composant n'affiche alors rien). */
  iconKey: string | null;
  /** Préréglage global actuel : porte la coche ✓. */
  active: boolean;
  /** Raccourci affiché à droite (entrée active uniquement), sinon `null`. */
  hint: string | null;
  /** Ligne d'état « Réglages modifiés » : cochée, non activable. */
  readOnly?: boolean;
}

/** Libellé de la ligne d'état affichée en tête quand le préréglage global a été modifié à la main (aucun préréglage actif). */
export const CUSTOM_PRESET_LABEL = "Réglages modifiés";
export const CUSTOM_PRESET_ID = "__custom__";

export function buildPresetMenuItems(
  presets: readonly PresetMenuSource[],
  activePresetId: string | null,
  cycleShortcut: string | null,
): PresetMenuItem[] {
  const items = presets.map((p) => {
    const active = activePresetId !== null && p.id === activePresetId;
    return { id: p.id, label: p.label, iconKey: p.icon ?? null, active, hint: active ? cycleShortcut : null };
  });
  // Préréglage global modifié à la main (`activePresetId` nul, ou id disparu) : aucun préréglage n'est coché, ce qui
  // ressemblait à un menu cassé. On ajoute en tête une ligne d'état « Réglages modifiés », cochée et en lecture seule.
  const custom = !items.some((i) => i.active);
  return custom
    ? [{ id: CUSTOM_PRESET_ID, label: CUSTOM_PRESET_LABEL, iconKey: null, active: true, hint: null, readOnly: true }, ...items]
    : items;
}

/** Valeur courante affichée à droite de « Presets ▸ » : le préréglage global (ou « Réglages modifiés »). */
export function presetsEntryValue(items: readonly PresetMenuItem[]): string | null {
  return items.find((i) => i.active)?.label ?? null;
}

/**
 * Valeur courte du bouton de la barre d'outils : le préréglage global en mode « un seul préréglage » ;
 * « Règles · sinon X » en mode règles (`fallbackLabel` : préréglage de « Sinon », par défaut le global).
 */
export function presetButtonLabel(assignMode: AssignMode, items: readonly PresetMenuItem[], fallbackLabel?: string | null): string {
  const global = presetsEntryValue(items) ?? CUSTOM_PRESET_LABEL;
  return assignMode === "rules" ? `Règles · sinon ${fallbackLabel ?? global}` : global;
}

// ─────────────────────────────────────────────────────────────────────────────
// « Attribution automatique ▸ » — sous-menu radio (un seul préréglage / selon des règles), calqué sur
// `encoder.assignMode`, + « Configurer les règles… » (ouvre la liste de règles). Mêmes libellés partout : menus, bouton
// de la barre d'outils, page Attribution automatique.
// ─────────────────────────────────────────────────────────────────────────────

export const AUTO_ASSIGN_LABEL = "Attribution automatique";

/** Titre de la liste de règles (AutoPresetRules) : ancre de « Configurer les règles… ». */
export const AUTO_ASSIGN_ANCHORS = {
  rules: "Règles · par priorité",
} as const;

/** Libellés des deux modes, identiques dans toute l'app. */
export const ASSIGN_MODE_LABELS: Readonly<Record<AssignMode, string>> = {
  none: "Un seul préréglage",
  rules: "Selon des règles",
};

export interface AutoAssignRadio {
  mode: AssignMode;
  label: string;
  /** Radio coché : exactement un. */
  checked: boolean;
}

export interface AutoAssignConfigure {
  label: string;
  /** Ancre de la section à ouvrir dans Préréglages. */
  anchor: string;
}

export interface AutoAssignModel {
  radios: AutoAssignRadio[];
  /** Toujours présent : on peut préparer ses règles avant de passer en mode règles. */
  configure: AutoAssignConfigure;
}

/** Valeur courante affichée à droite de « Attribution automatique ▸ » (version courte). */
export const AUTO_ASSIGN_VALUE: Readonly<Record<AssignMode, string>> = { none: "Un seul", rules: "Règles" };

/** Les deux modes, dans l'ordre d'affichage, le mode courant coché. */
export function autoAssignEntries(assignMode: AssignMode): AutoAssignRadio[] {
  return (["none", "rules"] as const).map((mode) => ({ mode, label: ASSIGN_MODE_LABELS[mode], checked: mode === assignMode }));
}

export function buildAutoAssignMenu(assignMode: AssignMode): AutoAssignModel {
  return {
    radios: autoAssignEntries(assignMode),
    configure: { label: "Configurer les règles…", anchor: AUTO_ASSIGN_ANCHORS.rules },
  };
}
