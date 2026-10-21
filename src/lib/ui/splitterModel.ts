// splitterModel.ts — logique pure de base/Splitter : bornage, pas clavier, glissement.
// Séparée du composant pour être testée sans DOM.

/** Pas des flèches (px) ; Maj = pas fin. */
export const SPLITTER_STEP = 10;
export const SPLITTER_STEP_FINE = 1;

/** Borne et arrondit `v` dans [min, max]. `max < min` : `min` l'emporte. */
export function clampSplit(v: number, min: number, max: number): number {
  const hi = Math.max(min, max);
  if (!Number.isFinite(v)) return min;
  return Math.min(hi, Math.max(min, Math.round(v)));
}

/**
 * Nouvelle valeur après une touche, ou `null` si la touche n'est pas gérée.
 * `invert` : la zone mesurée est à DROITE du séparateur (ex. inspecteur) ; →  la réduit, ← l'agrandit.
 * Home / End : bornes (Home = min, End = max) — complément WAI-ARIA du séparateur à valeur.
 */
export function splitterKeyValue(
  value: number, key: string, shift: boolean, min: number, max: number, invert: boolean,
): number | null {
  const step = shift ? SPLITTER_STEP_FINE : SPLITTER_STEP;
  switch (key) {
    case "ArrowLeft":
      return clampSplit(value + (invert ? step : -step), min, max);
    case "ArrowRight":
      return clampSplit(value + (invert ? -step : step), min, max);
    case "Home":
      return clampSplit(min, min, max);
    case "End":
      return clampSplit(max, min, max);
    default:
      return null;
  }
}

/** Valeur pendant le glissement : valeur de départ + déplacement horizontal du pointeur. */
export function splitterDragValue(
  startValue: number, startX: number, currentX: number, min: number, max: number, invert: boolean,
): number {
  const dx = currentX - startX;
  return clampSplit(startValue + (invert ? -dx : dx), min, max);
}
