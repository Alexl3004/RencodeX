// windowSizing.ts — tailles MANUELLES mémorisées des fenêtres d'outils (logique pure, testable sans DOM).
//
// La taille « automatique » n'est plus calculée ici : c'est le CSS (AppWindow.svelte, classe `win-auto`) qui donne à la
// fenêtre la hauteur de son contenu, plafonnée à l'écran. Ce module ne gère que l'override : la taille choisie à la
// main par l'utilisateur, mémorisée par WindowId. L'override n'est JAMAIS agrandi automatiquement, seulement recadré.

export interface Size { width: number; height: number }
export interface Viewport { width: number; height: number }
export interface SizeLimits { minWidth: number; minHeight: number }

export const EDGE_MARGIN = 12;

const finite = (n: number): boolean => Number.isFinite(n) && n > 0;

/** Recadre un override dans le viewport (jamais agrandi, sauf pour respecter les minimums). `top` = bord haut de la fenêtre. */
export function clampOverride(o: Size, vp: Viewport, lim: SizeLimits, top = EDGE_MARGIN): Size {
  const maxW = Math.max(lim.minWidth, vp.width - 2 * EDGE_MARGIN);
  const maxH = Math.max(lim.minHeight, vp.height - top - EDGE_MARGIN);
  return {
    width: Math.round(Math.min(Math.max(o.width, lim.minWidth), maxW)),
    height: Math.round(Math.min(Math.max(o.height, lim.minHeight), maxH)),
  };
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
