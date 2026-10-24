// ─────────────────────────────────────────────────────────────────────────────
// autoAssignModalModel.ts — modale « Attribution automatique des presets » (lot 4). Logique pure, testable
// (aucune dépendance Svelte / Tauri). Les modes, les libellés longs et les ancres viennent de presetsMenuModel.ts
// (sous-menu « Attribution automatique ▸ ») : la modale n'a PAS sa propre logique d'attribution, elle appelle le même
// `encoder.setAssignMode` et le même `openPresetsSection`.
// ─────────────────────────────────────────────────────────────────────────────

import { AUTO_ASSIGN_ANCHORS, AUTO_ASSIGN_LABEL, buildAutoAssignMenu, type AssignMode } from "./presetsMenuModel";

export const AUTO_ASSIGN_MODAL_TITLE = "Attribution automatique des presets";

/** Libellé court du bouton radio ; `hint` = libellé long du sous-menu (source unique : `buildAutoAssignMenu`). */
const SHORT: Record<AssignMode, string> = { none: "Aucune", profiles: "Profils", rules: "Règles" };

export interface AssignChoice { mode: AssignMode; label: string; hint: string; checked: boolean }

export function buildAssignChoices(current: AssignMode): AssignChoice[] {
  return buildAutoAssignMenu(current).radios.map((r) => ({
    mode: r.mode,
    label: SHORT[r.mode],
    hint: r.mode === "none" ? "Preset fixe pour tous les fichiers" : r.label,
    checked: r.checked,
  }));
}

export interface AssignSummary {
  mode: AssignMode;
  /** « Profils par type de contenu », « Règles selon la source », « Aucune ». */
  modeLabel: string;
  /** Éléments configurés (profils avec un preset / règles activées) ; `null` en mode « Aucune ». */
  count: number | null;
  /** Phrase d'aperçu : « 3 profils configurés », « Aucune règle activée », « Preset fixe… ». */
  detail: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export function summarizeAssignment(
  mode: AssignMode,
  contentProfiles: Readonly<Record<string, string | undefined>>,
  rules: readonly { enabled: boolean }[],
): AssignSummary {
  const modeLabel = buildAutoAssignMenu(mode).radios.find((r) => r.mode === mode)!.label;
  if (mode === "none") return { mode, modeLabel, count: null, detail: "Aucune attribution automatique : le preset sélectionné s'applique à tous les fichiers." };
  if (mode === "profiles") {
    const n = Object.values(contentProfiles).filter((v) => typeof v === "string" && v !== "").length;
    return { mode, modeLabel, count: n, detail: n === 0 ? "Aucun profil configuré" : `${plural(n, "profil configuré", "profils configurés")}` };
  }
  const n = rules.filter((r) => r.enabled).length;
  return { mode, modeLabel, count: n, detail: n === 0 ? "Aucune règle activée" : `${plural(n, "règle activée", "règles activées")} sur ${rules.length}` };
}

/** Ancre de « Ouvrir les réglages détaillés » : section du mode actif ; « Aucune » → sélecteur de mode (AutoAssignment). */
export function detailAnchor(mode: AssignMode): string {
  return mode === "none" ? AUTO_ASSIGN_LABEL : AUTO_ASSIGN_ANCHORS[mode];
}

/** Ancres qui mènent à la vue « Attribution automatique » de la fenêtre Préréglages (et non à la liste). */
export const AUTO_VIEW_ANCHORS: readonly string[] = [AUTO_ASSIGN_LABEL, AUTO_ASSIGN_ANCHORS.profiles, AUTO_ASSIGN_ANCHORS.rules];
export const isAutoViewAnchor = (a: string | undefined): boolean => a !== undefined && AUTO_VIEW_ANCHORS.includes(a);
