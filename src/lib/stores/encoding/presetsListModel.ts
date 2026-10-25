// presetsListModel.ts
// Logique pure de la liste compacte « Préréglages » (lot 3) : quels presets figurent dans l'onglet
// « Modifications », comment les trier, ce qui les distingue du preset par défaut, et la sélection
// par défaut de l'onglet « Comparaison ». Aucune dépendance Svelte / Tauri → testable seul.
//
// Définition retenue de « modifié » :
//   · tout preset PERSONNEL (créé ou dupliqué par l'utilisateur) ;
//   · tout preset INTÉGRÉ dont la version effective diffère de la version d'usine.
// Un preset intégré intact n'est jamais listé (il reste disponible dans la Comparaison et dans le menu Presets).

import type { EncodePreset } from "../types";
import { BUILTIN_PRESETS } from "../prefs/builtinPresets";
import { comparePresets, type CompareRow } from "./presetCompare";

export type ModsSort = "name" | "date";

export interface ModRow {
  preset: EncodePreset;
  /** `custom` = créé par l'utilisateur ; `builtin` = intégré modifié. */
  origin: "custom" | "builtin";
  /** Preset sélectionné (`encoder.activePresetId`) : porte la coche ✓. */
  active: boolean;
  /** Preset par défaut des nouvelles sessions. */
  isDefault: boolean;
  /** Libellés des réglages qui diffèrent du preset par défaut (vide si c'est lui, ou s'il n'y en a pas). */
  diffs: string[];
  /** Date affichée / triée (ms epoch), `null` si inconnue. */
  date: number | null;
}

const FACTORY = new Map(BUILTIN_PRESETS.map((b) => [b.id, b]));

/** Date de création lue dans un id `enc_custom_<ms>` ; `null` sinon (id importé, intégré…). */
export function idTimestamp(id: string): number | null {
  const m = /^enc_custom_(\d{10,})$/.exec(id);
  return m ? Number(m[1]) : null;
}

/** Date de dernière modification, à défaut de création ; `null` si aucune n'est connue. */
export function presetDate(p: EncodePreset): number | null {
  return p.modifiedAt ?? idTimestamp(p.id);
}

/** Un préréglage intégré effectif diffère-t-il de sa version d'usine (réglages, nom, icône, description) ? */
export function isBuiltinModified(effective: EncodePreset, factory: EncodePreset | undefined = FACTORY.get(effective.id)): boolean {
  if (!factory) return false;
  if (effective.label !== factory.label) return true;
  if ((effective.icon ?? null) !== (factory.icon ?? null)) return true;
  if ((effective.description ?? null) !== (factory.description ?? null)) return true;
  return comparePresets(effective, factory).some((r) => r.diff);
}

/** Réglages qui diffèrent de `reference` (vide si `p` est `reference`, ou si `reference` est introuvable). */
export function diffsVsDefault(p: EncodePreset, reference: EncodePreset | undefined): string[] {
  if (!reference || reference.id === p.id) return [];
  return comparePresets(p, reference).filter((r: CompareRow) => r.diff).map((r) => r.label);
}

export interface ModsInput {
  /** `encoder.allEncodePresets()` : intégrés effectifs, puis personnalisés. */
  presets: readonly EncodePreset[];
  activeId: string | null;
  defaultId: string;
  sort: ModsSort;
}

const byName = (a: ModRow, b: ModRow) => a.preset.label.localeCompare(b.preset.label, "fr", { sensitivity: "base", numeric: true });

/** Lignes de l'onglet « Modifications » (vide si rien n'est modifié). */
export function buildModRows({ presets, activeId, defaultId, sort }: ModsInput): ModRow[] {
  const reference = presets.find((p) => p.id === defaultId);
  const rows: ModRow[] = [];
  for (const p of presets) {
    const builtin = FACTORY.has(p.id);
    if (builtin && !isBuiltinModified(p)) continue;
    rows.push({
      preset: p,
      origin: builtin ? "builtin" : "custom",
      active: activeId !== null && p.id === activeId,
      isDefault: p.id === defaultId,
      diffs: diffsVsDefault(p, reference),
      date: presetDate(p),
    });
  }
  if (sort === "name") return rows.sort(byName);
  // Date : la plus récente d'abord ; sans date en dernier ; égalité → nom.
  return rows.sort((a, b) => (b.date ?? -1) - (a.date ?? -1) || byName(a, b));
}

export interface CompareSelection { a: string | null; b: string | null }

/**
 * Sélection effective de l'onglet « Comparaison ».
 * A = choix de l'utilisateur s'il existe encore, sinon le preset actif, sinon le premier ;
 * B = choix de l'utilisateur s'il existe encore et diffère de A, sinon le premier AUTRE preset.
 */
export function resolveCompare(
  presets: readonly { id: string }[],
  pickA: string | null,
  pickB: string | null,
  activeId: string | null,
): CompareSelection {
  const has = (id: string | null): id is string => id !== null && presets.some((p) => p.id === id);
  const a = has(pickA) ? pickA : has(activeId) ? activeId : (presets[0]?.id ?? null);
  const b = has(pickB) && pickB !== a ? pickB : (presets.find((p) => p.id !== a)?.id ?? null);
  return { a, b };
}

/** « 12 mars 2026 » (fr) ; « — » si la date est inconnue. */
export function formatPresetDate(ms: number | null): string {
  if (ms === null) return "—";
  return new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
}
