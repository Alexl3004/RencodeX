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

/** Surfaces qui gardent le clavier pour elles quand elles sont ouvertes (menu, liste, fenêtre, palette, volet). */
const KEY_OWNERS = '[aria-modal="true"], [role="menu"], [role="listbox"], [data-surface="palette"], [data-surface="flyout"][data-state="open"]';

/**
 * Vue centrale ouverte (calage, lecteur agrandi) : la touche est pour elle si le focus y est, ou s'il est resté
 * ailleurs (liste masquée, inspecteur) hors champ de saisie — tant qu'aucun menu, liste, fenêtre ou palette n'est ouvert.
 * `inside` dit si le focus est déjà dans la vue (les boutons de la vue gardent alors Espace / Entrée).
 */
export function viewKeyTarget(target: EventTarget | null, root: Element | null): { owns: boolean; inside: boolean } {
  if (!root || (typeof document !== "undefined" && document.querySelector(KEY_OWNERS))) return { owns: false, inside: false };
  const t = target as Element | null;
  const inside = !!t && typeof t.nodeType === "number" && root.contains(t);
  if (inside) return { owns: true, inside };
  return { owns: !isEditableTarget(t), inside: false };
}

/** Champ où Échap appartient à l'éditeur (saisie, liste déroulante, contenu éditable). */
export function isEditableTarget(t: EventTarget | null): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  const tag = el?.tagName?.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el?.isContentEditable;
}
