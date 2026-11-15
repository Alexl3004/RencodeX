// selectModel.ts — logique pure de la liste déroulante <Select> (ComboBox Windows 11, motif WAI-ARIA « select-only combobox »).
// Navigation dans les options (entrées désactivées sautées, sans boucle), traduction des touches en actions, placement de la
// liste sous / au-dessus du champ. Sans DOM : testée dans selectModel.test.ts.

export interface OptionLike {
  disabled?: boolean;
}

/** Option de <Select> (src/ui/base/Select.svelte). */
export interface SelectOption<V> extends OptionLike {
  value: V;
  label: string;
  /** Infobulle de l'option (texte complet, détail). */
  title?: string;
  /** Détail atténué affiché à droite du libellé dans la liste (ex. « H.265 · CRF 22 »), jamais dans le champ. */
  hint?: string;
}

/** Prochaine option activable à partir de `from` dans le sens `delta` (±1) ; reste sur place en bout de liste. */
export function stepIndex(options: readonly OptionLike[], from: number, delta: 1 | -1): number {
  for (let i = from + delta; i >= 0 && i < options.length; i += delta) {
    if (!options[i].disabled) return i;
  }
  return from;
}

/** Première (`first`) ou dernière (`last`) option activable ; -1 si aucune. */
export function edgeIndex(options: readonly OptionLike[], edge: "first" | "last"): number {
  if (edge === "first") return options.findIndex((o) => !o.disabled);
  for (let i = options.length - 1; i >= 0; i--) if (!options[i].disabled) return i;
  return -1;
}

/** Déplacement d'une « page » (≈ hauteur visible de la liste) dans le sens `delta`, borné à la liste. */
export function pageIndex(options: readonly OptionLike[], from: number, delta: 1 | -1, page = 10): number {
  let target = Math.min(Math.max(from + delta * page, 0), options.length - 1);
  // Atterrit sur une option activable : on recule vers `from` si la cible est désactivée.
  while (target !== from && options[target]?.disabled) target -= delta;
  return target;
}

export type SelectAction =
  | { type: "open" }
  | { type: "close"; commit: boolean }
  | { type: "move"; to: "next" | "prev" | "first" | "last" | "page-next" | "page-prev" }
  | { type: "type"; char: string }
  | { type: "none" };

export interface KeyLike {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/**
 * Touche → action. Fermée : Entrée / Espace / Alt+↓ / F4 ouvrent ; ↑ ↓ Début Fin changent la valeur directement (comme une
 * ComboBox Windows). Ouverte : ↑ ↓ Début Fin Page↑ Page↓ déplacent l'option active ; Entrée, Alt+↑, F4 et Tab valident ;
 * Échap ferme sans changer. Une lettre fait une recherche par préfixe (`typing` : saisie en cours, l'Espace en fait partie).
 */
export function selectKeyAction(e: KeyLike, open: boolean, typing = false): SelectAction {
  if (e.ctrlKey || e.metaKey) return { type: "none" };
  const k = e.key;
  if (!open) {
    if (k === "Enter" || k === "F4" || (k === " " && !typing) || (e.altKey && k === "ArrowDown")) return { type: "open" };
  } else {
    if (k === "Escape") return { type: "close", commit: false };
    if (k === "Enter" || k === "Tab" || k === "F4" || (k === " " && !typing) || (e.altKey && k === "ArrowUp")) return { type: "close", commit: true };
    if (k === "PageDown") return { type: "move", to: "page-next" };
    if (k === "PageUp") return { type: "move", to: "page-prev" };
  }
  if (e.altKey) return { type: "none" };
  if (k === "ArrowDown") return { type: "move", to: "next" };
  if (k === "ArrowUp") return { type: "move", to: "prev" };
  if (k === "Home") return { type: "move", to: "first" };
  if (k === "End") return { type: "move", to: "last" };
  if (k.length === 1 && k !== " ") return { type: "type", char: k };
  if (k === " " && typing) return { type: "type", char: k };
  return { type: "none" };
}

/** Index cible d'un déplacement. */
export function moveIndex(options: readonly OptionLike[], from: number, to: Extract<SelectAction, { type: "move" }>["to"]): number {
  switch (to) {
    case "next": return from < 0 ? edgeIndex(options, "first") : stepIndex(options, from, 1);
    case "prev": return from < 0 ? edgeIndex(options, "last") : stepIndex(options, from, -1);
    case "first": return edgeIndex(options, "first");
    case "last": return edgeIndex(options, "last");
    case "page-next": return from < 0 ? edgeIndex(options, "first") : pageIndex(options, from, 1);
    case "page-prev": return from < 0 ? edgeIndex(options, "last") : pageIndex(options, from, -1);
  }
}

export interface Rect { left: number; top: number; width: number; height: number }

export interface ListPlacement {
  left: number;
  top: number;
  /** Largeur minimale = celle du champ. */
  minWidth: number;
  /** Hauteur maximale disponible du côté choisi (la liste défile au-delà). */
  maxHeight: number;
  above: boolean;
}

/**
 * Place la liste sous le champ, ou au-dessus si la place manque dessous et qu'il y en a plus dessus. Bornée à la fenêtre
 * (marge `margin`), hauteur plafonnée à `maxList`.
 */
export function placeList(
  anchor: Rect,
  list: { width: number; height: number },
  vp: { w: number; h: number },
  { gap = 4, margin = 8, maxList = 320 }: { gap?: number; margin?: number; maxList?: number } = {},
): ListPlacement {
  const below = vp.h - (anchor.top + anchor.height) - gap - margin;
  const aboveSpace = anchor.top - gap - margin;
  const wanted = Math.min(list.height, maxList);
  const above = wanted > below && aboveSpace > below;
  const maxHeight = Math.max(0, Math.min(maxList, above ? aboveSpace : below));
  const h = Math.min(wanted, maxHeight);
  const top = above ? anchor.top - gap - h : anchor.top + anchor.height + gap;
  const width = Math.max(list.width, anchor.width);
  const left = Math.max(margin, Math.min(anchor.left, vp.w - margin - width));
  return { left, top, minWidth: anchor.width, maxHeight, above };
}

/** Options de <Segmented> (`id` / `label` / `title`) → options de <Select> : pour passer un choix en ligne en liste. */
export function fromSegments<V>(
  options: readonly { id: V; label: string; title?: string; hint?: string; disabled?: boolean }[],
): SelectOption<V>[] {
  return options.map((o) => ({ value: o.id, label: o.label, title: o.title, hint: o.hint, disabled: o.disabled }));
}
