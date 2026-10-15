// columnWidths.ts — largeurs (en %) des colonnes du tableau : valeurs par défaut,
// normalisation sur les colonnes visibles et redimensionnement. Logique pure, sans UI.

export type ColKey = "name" | "size" | "audio" | "subs" | "time" | "preset" | "status";
export type ColWidths = Record<ColKey, number>;

/** Ordre d'affichage. « name » et « status » sont toujours visibles, les autres sont masquables. */
export const COL_ORDER: readonly ColKey[] = ["name", "size", "audio", "subs", "time", "preset", "status"];

/** Largeurs d'usine (somme = 100). */
export const DEFAULT_COL_WIDTHS: Readonly<ColWidths> = {
  name: 37, size: 8, audio: 11, subs: 11, time: 8, preset: 11, status: 14,
};

/** Largeur minimale d'une colonne (%) : en dessous, le contenu serait rogné. */
export const MIN_COL_WIDTHS: Readonly<ColWidths> = {
  name: 20, size: 6, audio: 8, subs: 8, time: 6, preset: 9, status: 10,
};

const MAX_COL_WIDTH = 100;
const EPSILON = 0.05;

export function defaultColWidths(): ColWidths {
  return { ...DEFAULT_COL_WIDTHS };
}

/**
 * Largeurs réellement appliquées : les colonnes visibles se partagent 100 %,
 * en gardant leurs proportions. Une colonne masquée libère sa place, et la retrouve
 * (avec sa largeur mémorisée) quand elle réapparaît.
 */
export function effectiveWidths(widths: ColWidths, visible: readonly ColKey[]): Partial<ColWidths> {
  const total = visible.reduce((sum, k) => sum + widths[k], 0);
  const out: Partial<ColWidths> = {};
  for (const k of visible) out[k] = total > 0 ? (widths[k] / total) * 100 : 100 / visible.length;
  return out;
}

/**
 * Poignée située à droite de `key` : la colonne gagne `delta` (%, négatif pour réduire)
 * aux dépens de la colonne visible suivante, le total reste donc à 100. Le déplacement
 * est borné par les largeurs minimales des deux colonnes. La dernière colonne visible
 * n'a pas de poignée (renvoie `widths` tel quel).
 *
 * `widths` doit être l'état au début du glissement : `delta` est le déplacement total
 * depuis ce moment, pas un incrément.
 */
export function resizeColumn(
  widths: ColWidths,
  visible: readonly ColKey[],
  key: ColKey,
  delta: number,
): ColWidths {
  const i = visible.indexOf(key);
  if (i < 0 || i >= visible.length - 1 || !Number.isFinite(delta)) return widths;
  const next = visible[i + 1];
  const eff = effectiveWidths(widths, visible);
  const a = eff[key] ?? 0;
  const b = eff[next] ?? 0;
  // Une colonne déjà sous son minimum (ex. après réaffichage d'une autre) ne « saute » pas.
  const lo = Math.min(0, MIN_COL_WIDTHS[key] - a);
  const hi = Math.max(0, b - MIN_COL_WIDTHS[next]);
  const d = Math.max(lo, Math.min(hi, delta));
  return { ...widths, ...eff, [key]: a + d, [next]: b - d } as ColWidths;
}

/** Même répartition que celle d'usine ? (comparée sur les colonnes visibles) */
export function isDefaultWidths(widths: ColWidths, visible: readonly ColKey[]): boolean {
  const cur = effectiveWidths(widths, visible);
  const def = effectiveWidths(DEFAULT_COL_WIDTHS, visible);
  return visible.every((k) => Math.abs((cur[k] ?? 0) - (def[k] ?? 0)) < EPSILON);
}

/** Valide des largeurs lues du stockage : toute valeur invalide retombe sur le défaut de sa colonne. */
export function sanitizeColWidths(raw: unknown): ColWidths {
  const out = defaultColWidths();
  if (!raw || typeof raw !== "object") return out;
  for (const k of COL_ORDER) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isFinite(v)) {
      out[k] = Math.min(MAX_COL_WIDTH, Math.max(MIN_COL_WIDTHS[k], v));
    }
  }
  return out;
}

/**
 * Ancien format : seule la largeur de « Fichier de sortie » était mémorisée, les autres
 * colonnes se partageaient le reste. On reproduit cette répartition.
 */
export function widthsFromLegacyName(name: number): ColWidths {
  const n = Math.min(70, Math.max(MIN_COL_WIDTHS.name, name));
  const others = 100 - DEFAULT_COL_WIDTHS.name;
  const scale = (100 - n) / others;
  const out = defaultColWidths();
  for (const k of COL_ORDER) out[k] = k === "name" ? n : DEFAULT_COL_WIDTHS[k] * scale;
  return out;
}
