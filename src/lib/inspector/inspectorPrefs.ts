// inspectorPrefs.ts — mémorise la largeur de l'inspecteur (localStorage, valeurs validées :
// une valeur corrompue retombe sur le défaut). Modèle : `fileTable/tablePrefs.ts`.
//
// Ce qui est persisté ICI : la largeur choisie par l'utilisateur (globale, tous lancements).
// Ce qui ne l'est PAS : l'onglet actif (mémoire du lancement, voir inspector.store).
//
// Largeur : défaut 420 px, minimum 420 px, maximum 50 % de la fenêtre (la liste n'impose plus de largeur minimale,
// mais on lui garde au moins LIST_MIN_WIDTH quand la fenêtre est à sa taille minimale : voir le test « fenêtre minimale »).
// Plus de seuil « fenêtre étroite » : le défaut est simplement borné par la fenêtre (à 1100 px : 420 ≤ 550).
//
// On stocke la largeur DEMANDÉE (non bornée par la fenêtre courante) : réduire puis
// ré-agrandir la fenêtre ne perd pas le réglage. Le bornage se fait à la lecture.
// Une valeur d'une version précédente (320–900 px) se charge sans erreur, puis est
// bornée à la lecture ; seule la plage absolue [420 ; 1280] est imposée à la désérialisation.

const KEY = "rencodex.inspector.v1";

export const INSPECTOR_PREFS_KEY = KEY;

/** Largeur minimale de l'inspecteur (c'est aussi le minimum absolu d'une valeur stockée). */
export const INSPECTOR_MIN_WIDTH = 420;
/** Largeur par défaut (bornée par la fenêtre si celle-ci est très étroite). */
export const INSPECTOR_DEFAULT_WIDTH = 420;
/** Part maximale de la fenêtre occupée par l'inspecteur. */
export const INSPECTOR_MAX_RATIO = 0.5;
/** Maximum absolu d'une valeur stockée (fenêtres très larges) ; l'affichage est borné par INSPECTOR_MAX_RATIO. */
export const INSPECTOR_MAX_WIDTH = 1280;
/** Largeur de liste à garantir quand la fenêtre est à sa taille minimale (minWidth de tauri.conf.json). */
export const LIST_MIN_WIDTH = 480;
/** Largeur de fenêtre supposée si la valeur reçue est invalide (défaut Tauri). */
const FALLBACK_VIEWPORT = 1366;

export interface InspectorPrefs {
  /** Largeur choisie (px) ; null = suivre le défaut selon la fenêtre. */
  width: number | null;
  /** Ouvrir le rapport de fin (Avancé › Fichier source) quand le fichier inspecté se termine. Activé par défaut. */
  autoOpenInfos: boolean;
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

const browserStorage = (): Storage | null => (typeof localStorage !== "undefined" ? localStorage : null);

const usableViewport = (vw: number): number => (Number.isFinite(vw) && vw > 0 ? vw : FALLBACK_VIEWPORT);

export function defaultInspectorPrefs(): InspectorPrefs {
  return { width: null, autoOpenInfos: true };
}

/** Bornes du séparateur pour cette fenêtre : 420 → 50 % de la fenêtre (jamais sous le minimum). */
export function inspectorWidthBounds(viewportWidth: number): { min: number; max: number } {
  const max = Math.floor(usableViewport(viewportWidth) * INSPECTOR_MAX_RATIO);
  return { min: INSPECTOR_MIN_WIDTH, max: Math.min(INSPECTOR_MAX_WIDTH, Math.max(INSPECTOR_MIN_WIDTH, max)) };
}

/** Défaut pour cette fenêtre : 420 px, borné. Valeur de fenêtre invalide → fenêtre supposée de 1366 px. */
export function defaultInspectorWidth(viewportWidth: number): number {
  const { min, max } = inspectorWidthBounds(viewportWidth);
  return Math.min(max, Math.max(min, INSPECTOR_DEFAULT_WIDTH));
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
    out.width = Math.min(INSPECTOR_MAX_WIDTH, Math.max(INSPECTOR_MIN_WIDTH, Math.round(w)));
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
