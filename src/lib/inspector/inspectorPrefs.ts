// inspectorPrefs.ts — mémorise la largeur de l'inspecteur (localStorage, valeurs validées :
// une valeur corrompue retombe sur le défaut). Modèle : `fileTable/tablePrefs.ts`.
//
// Ce qui est persisté ICI : la largeur choisie par l'utilisateur (globale, tous lancements).
// Ce qui ne l'est PAS : l'onglet actif (mémoire du lancement, voir inspector.store).
//
// Seuils : fenêtre ≥ 1200 px → inspecteur 460 ; 1100–1200 px → 360. Plus large qu'à l'origine (380 / 320) :
// les 7 onglets (icône + libellé fixes) et l'éditeur de pistes y respirent, et le tableau reste compact.
// Bornes du séparateur : ≥ 1200 px → 360–640 (défaut 460) ; 1100–1200 px → 320–480 (défaut 360).
//
// On stocke la largeur DEMANDÉE (non bornée par la fenêtre courante) : réduire puis
// ré-agrandir la fenêtre ne perd pas le réglage. Le bornage se fait à la lecture.

const KEY = "rencodex.inspector.v1";

export const INSPECTOR_PREFS_KEY = KEY;

/** Largeur minimale à partir du seuil large. */
export const INSPECTOR_MIN_WIDTH = 360;
/** Largeur minimale sous le seuil large (c'est aussi le minimum absolu d'une valeur stockée). */
export const INSPECTOR_NARROW_MIN_WIDTH = 320;
/** Défaut sous le seuil large. */
export const INSPECTOR_NARROW_WIDTH = 360;
/** Défaut à partir du seuil large. */
export const INSPECTOR_WIDE_WIDTH = 460;
/** Seuil (px de fenêtre) entre 360 et 460. */
export const INSPECTOR_WIDE_BREAKPOINT = 1200;
/** Maximum absolu (valeur stockée valide au plus). */
export const INSPECTOR_MAX_WIDTH = 640;
/** Maximum sous le seuil large. */
export const INSPECTOR_NARROW_MAX_WIDTH = 480;

export interface InspectorPrefs {
  /** Largeur choisie (px) ; null = suivre le défaut selon la fenêtre. */
  width: number | null;
  /** Ouvrir l'onglet Infos (rapport de fin) quand le fichier inspecté se termine. Activé par défaut. */
  autoOpenInfos: boolean;
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

const browserStorage = (): Storage | null => (typeof localStorage !== "undefined" ? localStorage : null);

const isWide = (viewportWidth: number): boolean =>
  Number.isFinite(viewportWidth) ? viewportWidth >= INSPECTOR_WIDE_BREAKPOINT : true;

export function defaultInspectorPrefs(): InspectorPrefs {
  return { width: null, autoOpenInfos: true };
}

/** Défaut selon la largeur de fenêtre (460 si ≥ 1200 px, sinon 360). Valeur invalide → large. */
export function defaultInspectorWidth(viewportWidth: number): number {
  return isWide(viewportWidth) ? INSPECTOR_WIDE_WIDTH : INSPECTOR_NARROW_WIDTH;
}

/** Bornes du séparateur pour cette fenêtre. */
export function inspectorWidthBounds(viewportWidth: number): { min: number; max: number } {
  return isWide(viewportWidth)
    ? { min: INSPECTOR_MIN_WIDTH, max: INSPECTOR_MAX_WIDTH }
    : { min: INSPECTOR_NARROW_MIN_WIDTH, max: INSPECTOR_NARROW_MAX_WIDTH };
}

/** Borne et arrondit une largeur ; non fini → défaut de la fenêtre. */
export function clampInspectorWidth(width: number, viewportWidth: number): number {
  if (typeof width !== "number" || !Number.isFinite(width)) return defaultInspectorWidth(viewportWidth);
  const { min, max } = inspectorWidthBounds(viewportWidth);
  return Math.min(max, Math.max(min, Math.round(width)));
}

/** Largeur effective : réglage utilisateur borné, sinon défaut de la fenêtre. */
export function resolveInspectorWidth(prefs: InspectorPrefs, viewportWidth: number): number {
  return prefs.width === null
    ? defaultInspectorWidth(viewportWidth)
    : clampInspectorWidth(prefs.width, viewportWidth);
}

/** Valide des préférences lues du stockage : toute valeur invalide retombe sur le défaut. */
export function sanitizeInspectorPrefs(o: unknown): InspectorPrefs {
  const out = defaultInspectorPrefs();
  if (!o || typeof o !== "object") return out;
  const w = (o as { width?: unknown }).width;
  if (typeof w === "number" && Number.isFinite(w)) {
    out.width = Math.min(INSPECTOR_MAX_WIDTH, Math.max(INSPECTOR_NARROW_MIN_WIDTH, Math.round(w)));
  }
  // Booléen strict : toute autre valeur (corrompue, ancienne version sans le champ) → défaut (activé).
  const a = (o as { autoOpenInfos?: unknown }).autoOpenInfos;
  if (typeof a === "boolean") out.autoOpenInfos = a;
  return out;
}

export function loadInspectorPrefs(storage: ReadStorage | null = browserStorage()): InspectorPrefs {
  try {
    const raw = storage?.getItem(KEY);
    return raw ? sanitizeInspectorPrefs(JSON.parse(raw)) : defaultInspectorPrefs();
  } catch {
    return defaultInspectorPrefs(); // stockage indisponible ou JSON invalide
  }
}

export function saveInspectorPrefs(p: InspectorPrefs, storage: WriteStorage | null = browserStorage()): void {
  try { storage?.setItem(KEY, JSON.stringify(p)); } catch { /* stockage indisponible */ }
}
