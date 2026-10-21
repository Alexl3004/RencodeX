// focusZones.ts — zones majeures de l'Accueil pour F6 (cycle Windows standard). Pur → testable seul.

export type ZoneId = "table" | "inspector" | "toolbar";
/** Ordre du cycle F6 : table → inspecteur → barre d'outils → table. */
export const ZONE_ORDER: readonly ZoneId[] = ["table", "inspector", "toolbar"];

/** Indice suivant dans un cycle de `n` éléments (delta ±1). */
export function cycleIndex(i: number, delta: number, n: number): number {
  return n <= 0 ? 0 : (((i + delta) % n) + n) % n;
}

/** Zone suivante ; hors de toute zone (null) : on entre par la table (F6) ou la barre d'outils (Maj+F6). */
export function nextZone(current: ZoneId | null, backwards: boolean): ZoneId {
  if (current === null) return backwards ? ZONE_ORDER[ZONE_ORDER.length - 1] : ZONE_ORDER[0];
  return ZONE_ORDER[cycleIndex(ZONE_ORDER.indexOf(current), backwards ? -1 : 1, ZONE_ORDER.length)];
}

/** Champ où Échap appartient à l'éditeur (saisie, liste déroulante, contenu éditable). */
export function isEditableTarget(t: EventTarget | null): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  const tag = el?.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el?.isContentEditable;
}
