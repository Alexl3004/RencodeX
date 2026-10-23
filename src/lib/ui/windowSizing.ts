// windowSizing.ts — logique PURE du dimensionnement des fenêtres d'outils (testable sans DOM).
//
// Bornes (spec C) :
//   hauteur  = max(320, min(85 % du viewport, 900))  → plafond ; hauteur finale = min(contenu, plafond)
//   largeur  = min(contenu naturel, 85 % du viewport, 1100)
//   position = centrée, jamais clippée (marge 12 px)
// `vh` / `vw` = `window.innerHeight/innerWidth` au moment du calcul : relatifs au viewport de l'écran où se trouve la fenêtre.
//
// Précédence (spec A) : override mémorisé > auto-size. L'override n'est JAMAIS agrandi automatiquement.

export interface Size { width: number; height: number }
export interface Viewport { width: number; height: number }
export interface SizeLimits {
  minWidth: number;
  minHeight: number;
  /** Largeur « de lecture » : plafond de la largeur naturelle (WINDOW_META.width), au-delà les lignes de texte deviennent trop longues. */
  maxWidth?: number;
}

export const HEIGHT_FLOOR = 320;
export const HEIGHT_MAX = 900;
export const WIDTH_MAX = 1100;
export const VIEWPORT_RATIO = 0.85;
export const EDGE_MARGIN = 12;

/** Plafond de hauteur : max(320, min(85vh, 900)). */
export const heightCap = (vh: number): number => Math.max(HEIGHT_FLOOR, Math.min(vh * VIEWPORT_RATIO, HEIGHT_MAX));
/** Plafond de largeur : min(85vw, 1100). */
export const widthCap = (vw: number): number => Math.min(vw * VIEWPORT_RATIO, WIDTH_MAX);

const finite = (n: number): boolean => Number.isFinite(n) && n > 0;

/**
 * Taille auto d'une fenêtre. `natural` = taille naturelle mesurée du contenu (chrome compris).
 * Mesure invalide (0, NaN : contenu pas encore rendu) → repli sur les minimums, jamais sur une taille intermédiaire (spec B).
 */
export function computeAutoSize(natural: Size | null, vp: Viewport, lim: SizeLimits): Size {
  const hCap = heightCap(vp.height);
  const wCap = Math.min(widthCap(vp.width), Math.max(lim.maxWidth ?? Infinity, lim.minWidth));
  const minH = Math.min(lim.minHeight, hCap);
  const minW = Math.min(lim.minWidth, wCap);
  if (!natural || !finite(natural.width) || !finite(natural.height)) return { width: minW, height: minH };
  return {
    width: Math.round(Math.max(minW, Math.min(natural.width, wCap))),
    height: Math.round(Math.max(minH, Math.min(natural.height, hCap))),
  };
}

/**
 * Taille effective : l'override gagne tant qu'il existe (seulement recadré dans le viewport, jamais agrandi),
 * sinon la taille auto.
 */
export function resolveSize(auto: Size, override: Size | null, vp: Viewport, lim: SizeLimits): Size {
  if (!override) return auto;
  const maxW = Math.max(lim.minWidth, vp.width - 2 * EDGE_MARGIN);
  const maxH = Math.max(lim.minHeight, vp.height - 2 * EDGE_MARGIN);
  return {
    width: Math.round(Math.min(Math.max(override.width, lim.minWidth), maxW)),
    height: Math.round(Math.min(Math.max(override.height, lim.minHeight), maxH)),
  };
}

/** Position (coin haut-gauche) centrée horizontalement, sous la barre de titre, recadrée aux bords. */
export function placeWindow(size: Size, vp: Viewport, top: number): { x: number; y: number } {
  const x = Math.min(Math.max(Math.round((vp.width - size.width) / 2), EDGE_MARGIN), Math.max(EDGE_MARGIN, vp.width - size.width - EDGE_MARGIN));
  const y = Math.min(Math.max(top, EDGE_MARGIN), Math.max(EDGE_MARGIN, vp.height - size.height - EDGE_MARGIN));
  return { x, y };
}

// ─── Overrides mémorisés par WindowId ────────────────────────────────────────

export const SIZE_STORAGE_KEY = "rencodex.window.sizes";

export interface KeyValueStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const validSize = (v: unknown): v is Size => {
  const s = v as Size | null;
  return !!s && typeof s === "object" && finite(s.width) && finite(s.height);
};

/** Lecture tolérante : JSON absent / corrompu / entrées invalides → entrées valides seulement. */
export function parseOverrides(raw: string | null): Record<string, Size> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    const out: Record<string, Size> = {};
    for (const [k, v] of Object.entries(o)) if (validSize(v)) out[k] = { width: Math.round(v.width), height: Math.round(v.height) };
    return out;
  } catch { return {}; }
}

/** Magasin d'overrides (persisté via `storage`, injectable pour les tests). */
export function createSizeOverrides(storage: KeyValueStorage | null) {
  let map: Record<string, Size> = {};
  try { map = parseOverrides(storage?.getItem(SIZE_STORAGE_KEY) ?? null); } catch { map = {}; }
  const save = () => { try { storage?.setItem(SIZE_STORAGE_KEY, JSON.stringify(map)); } catch { /* quota : on garde en mémoire */ } };
  return {
    get: (id: string): Size | null => map[id] ?? null,
    has: (id: string): boolean => id in map,
    set(id: string, size: Size): void { if (validSize(size)) { map = { ...map, [id]: { width: Math.round(size.width), height: Math.round(size.height) } }; save(); } },
    clear(id: string): void { if (id in map) { const { [id]: _drop, ...rest } = map; map = rest; save(); } },
    snapshot: (): Record<string, Size> => ({ ...map }),
  };
}
export type SizeOverrides = ReturnType<typeof createSizeOverrides>;
