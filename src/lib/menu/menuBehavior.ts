// ─────────────────────────────────────────────────────────────────────────────
// menuBehavior.ts — logique pure des menus (positionnement, recherche par lettres, intention de survol).
// Aucune dépendance Svelte / DOM : testable sous Vitest. Consommé par src/ui/base/Menu.svelte.
// ─────────────────────────────────────────────────────────────────────────────

/** Marge minimale entre un menu et le bord de la fenêtre. */
export const MENU_MARGIN = 6;
/** Espace entre un menu et son ancre (titre de la barre) ou entre un sous-menu et son parent. */
export const MENU_GAP = 4;
/** Délai avant ouverture / bascule d'un sous-menu au survol (évite l'ouverture accidentelle). */
export const SUB_HOVER_DELAY = 200;
/** Délai sans frappe après lequel la saisie de lettres repart de zéro. */
export const TYPEAHEAD_RESET = 600;

export interface Size { w: number; h: number }
export interface Viewport { w: number; h: number }

export interface PlaceOptions {
  /** Ancre (x, y) : coordonnées du clic, ou coin bas-gauche du titre de menu. */
  x: number;
  y: number;
  /** `cursor` : bascule à gauche / au-dessus du point si la place manque. `element` : seulement borné (le menu reste collé à son titre). */
  anchor?: "cursor" | "element";
  /** `x` = bord DROIT du menu (déclencheur en bord de fenêtre). */
  alignEnd?: boolean;
  /** `y` = bord BAS du menu : il s'ouvre au-dessus de son déclencheur (barre en bas d'écran), borné si la place manque. */
  above?: boolean;
}

/** Position (coin haut-gauche) d'un menu : bascule verticale / horizontale si possible, puis borne dans la fenêtre. */
export function placeMenu(size: Size, vp: Viewport, o: PlaceOptions): { left: number; top: number } {
  // `alignEnd` = menu collé à un déclencheur en bord de fenêtre : il n'a pas de « point » à contourner, il est seulement borné.
  const cursor = (o.anchor ?? "cursor") === "cursor" && !o.alignEnd;
  let left = o.alignEnd ? o.x - size.w : o.x;
  let top = o.above ? o.y - size.h : o.y;

  if (left + size.w + MENU_MARGIN > vp.w) {
    // Pas de place à droite : on ouvre vers la gauche du point (menu contextuel Windows), sinon on borne.
    if (cursor && o.x - size.w >= MENU_MARGIN) left = o.x - size.w;
    else left = vp.w - size.w - MENU_MARGIN;
  }
  if (!o.above && top + size.h + MENU_MARGIN > vp.h) {
    // Pas de place en dessous : on ouvre vers le haut du point si le menu tient, sinon on borne.
    if (cursor && o.y - size.h >= MENU_MARGIN) top = o.y - size.h;
    else top = vp.h - size.h - MENU_MARGIN;
  }
  return { left: Math.max(MENU_MARGIN, left), top: Math.max(MENU_MARGIN, top) };
}

export interface FlyPlaceOptions {
  /** Rectangle du parent (menu ou sous-menu) et de l'entrée qui ouvre le sous-menu. */
  parent: { left: number; right: number };
  trigger: { top: number };
  /** Décalage de l'entrée par rapport au haut du sous-menu (bordure + marge interne), pour aligner la 1re entrée sur le déclencheur. */
  inset?: number;
}

/** Position d'un sous-menu : à droite du parent (à gauche sans place), aligné sur son entrée, toujours visible. */
export function placeFly(size: Size, vp: Viewport, o: FlyPlaceOptions): { left: number; top: number } {
  let left: number;
  if (o.parent.right + MENU_GAP + size.w + MENU_MARGIN <= vp.w) left = o.parent.right + MENU_GAP;
  else if (o.parent.left - MENU_GAP - size.w >= MENU_MARGIN) left = o.parent.left - MENU_GAP - size.w;
  else left = Math.max(MENU_MARGIN, vp.w - size.w - MENU_MARGIN); // fenêtre étroite : recouvre

  let top = o.trigger.top - (o.inset ?? 5);
  if (top + size.h + MENU_MARGIN > vp.h) top = vp.h - size.h - MENU_MARGIN;
  return { left, top: Math.max(MENU_MARGIN, top) };
}

// ── Saisie de lettres ───────────────────────────────────────────────────────

const norm = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");

/**
 * Index de l'entrée à atteindre pour la saisie `buffer`. Même lettre répétée (« aaa ») : parcourt les entrées qui
 * commencent par cette lettre ; sinon, première entrée dont le libellé commence par `buffer`, à partir de l'entrée
 * suivant `from` (boucle). `-1` si aucune.
 */
export function typeaheadIndex(labels: readonly string[], from: number, buffer: string): number {
  const b = norm(buffer);
  if (!b || labels.length === 0) return -1;
  const repeated = b.length > 1 && [...b].every((c) => c === b[0]);
  const needle = repeated ? b[0] : b;
  const start = repeated || b.length === 1 ? from + 1 : Math.max(from, 0); // saisie qui s'affine : on peut rester sur l'entrée courante
  for (let i = 0; i < labels.length; i++) {
    const idx = (start + i + labels.length) % labels.length;
    if (norm(labels[idx].trim()).startsWith(needle)) return idx;
  }
  return -1;
}

/** Accumule les lettres tapées ; repart de zéro après `TYPEAHEAD_RESET` ms sans frappe. */
export function createTypeahead(now: () => number = () => Date.now()) {
  let buffer = "";
  let last = 0;
  return {
    push(ch: string): string {
      const t = now();
      if (t - last > TYPEAHEAD_RESET) buffer = "";
      last = t;
      buffer += ch;
      return buffer;
    },
    /** Saisie en cours (l'Espace en fait partie, sinon il active l'entrée). */
    active(): boolean {
      return buffer !== "" && now() - last <= TYPEAHEAD_RESET;
    },
    reset() {
      buffer = "";
    },
  };
}

// ── Intention de survol ─────────────────────────────────────────────────────

export interface Scheduler {
  set: (fn: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
}

/**
 * Survol d'une entrée : applique `commit(name)` après `delay` ms. Une entrée survolée avant l'échéance annule la
 * précédente (un seul sous-menu à la fois, pas d'ouverture au passage de la souris). `immediate` (clic) applique tout de suite.
 */
export function createHoverIntent<T>(
  commit: (target: T) => void,
  current: () => T,
  delay = SUB_HOVER_DELAY,
  sched: Scheduler = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) },
) {
  let timer: unknown = null;
  let pending: { target: T } | null = null;
  const cancel = () => {
    if (timer !== null) sched.clear(timer);
    timer = null;
    pending = null;
  };
  return {
    /** Le pointeur est sur une entrée qui mène à `target` (un sous-menu, ou `null` = aucun). */
    hover(target: T) {
      if (target === current()) {
        cancel(); // déjà dans l'état voulu : rien à planifier
        return;
      }
      if (pending && pending.target === target) return; // déjà planifié : on garde l'échéance d'origine
      cancel();
      pending = { target };
      timer = sched.set(() => {
        timer = null;
        pending = null;
        commit(target);
      }, delay);
    },
    immediate(target: T) {
      cancel();
      commit(target);
    },
    cancel,
    pending: () => pending !== null,
  };
}
