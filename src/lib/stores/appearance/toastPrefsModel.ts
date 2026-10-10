// toastPrefsModel.ts — réglages des notifications (toasts) : position, animations,
// vitesse, durée, largeur… Logique pure (aucune dépendance Svelte / Tauri) → testable seule.
// Stockés dans AppearanceSettings.toast : persistance, export/import de config et
// réinitialisation héritent donc de ceux de l'apparence.

export const TOAST_POSITIONS = [
  "top-left", "top-center", "top-right",
  "bottom-left", "bottom-center", "bottom-right",
] as const;
export type ToastPosition = (typeof TOAST_POSITIONS)[number];

export const TOAST_ENTER_ANIMS = ["none", "fade", "slide", "rise", "scale", "pop", "blur"] as const;
export type ToastEnterAnim = (typeof TOAST_ENTER_ANIMS)[number];

export const TOAST_EXIT_ANIMS = ["none", "fade", "slide", "scale", "blur", "swipe"] as const;
export type ToastExitAnim = (typeof TOAST_EXIT_ANIMS)[number];

export type ToastSpeed = "fast" | "normal" | "slow";
export type ToastDuration = "short" | "normal" | "long";
export type ToastWidth = "compact" | "normal" | "large";
export type ToastMax = 3 | 5 | 8;
/** "system" = respecte « Réduire les animations » de Windows ; "always" = anime malgré ce réglage. */
export type ToastMotion = "system" | "always";

export interface ToastPrefs {
  position:     ToastPosition;
  enter:        ToastEnterAnim;
  exit:         ToastExitAnim;
  /** Vitesse des animations (et du reflow quand un toast part). */
  speed:        ToastSpeed;
  /** Échelle appliquée aux durées FINIES (les toasts persistants le restent). */
  duration:     ToastDuration;
  width:        ToastWidth;
  /** Nombre maximum de toasts visibles en même temps. */
  max:          ToastMax;
  /** Barre de compte à rebours en bas du toast. */
  showProgress: boolean;
  /** Fige le compte à rebours au survol (le focus clavier le fige toujours). */
  pauseOnHover: boolean;
  /** Filet coloré à gauche. */
  accentBar:    boolean;
  motion:       ToastMotion;
}

export const DEFAULT_TOAST_PREFS: ToastPrefs = {
  position: "bottom-right",
  enter: "slide",
  exit: "slide",
  speed: "normal",
  duration: "normal",
  width: "normal",
  max: 5,
  showProgress: true,
  pauseOnHover: true,
  accentBar: true,
  motion: "system",
};

export const TOAST_SPEED_FACTOR:    Record<ToastSpeed, number>    = { fast: 0.6, normal: 1, slow: 1.6 };
export const TOAST_DURATION_FACTOR: Record<ToastDuration, number> = { short: 0.6, normal: 1, long: 1.7 };
export const TOAST_WIDTH_PX:        Record<ToastWidth, number>    = { compact: 320, normal: 380, large: 460 };

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/** Réglages valides à partir de n'importe quoi (stockage ancien, corrompu, partiel). */
export function sanitizeToastPrefs(raw: unknown): ToastPrefs {
  const d = DEFAULT_TOAST_PREFS;
  if (!raw || typeof raw !== "object") return { ...d };
  const r = raw as Record<string, unknown>;
  return {
    position:     pick(r.position, TOAST_POSITIONS, d.position),
    enter:        pick(r.enter, TOAST_ENTER_ANIMS, d.enter),
    exit:         pick(r.exit, TOAST_EXIT_ANIMS, d.exit),
    speed:        pick(r.speed, ["fast", "normal", "slow"] as const, d.speed),
    duration:     pick(r.duration, ["short", "normal", "long"] as const, d.duration),
    width:        pick(r.width, ["compact", "normal", "large"] as const, d.width),
    max:          r.max === 3 || r.max === 8 ? r.max : 5,
    showProgress: bool(r.showProgress, d.showProgress),
    pauseOnHover: bool(r.pauseOnHover, d.pauseOnHover),
    accentBar:    bool(r.accentBar, d.accentBar),
    motion:       pick(r.motion, ["system", "always"] as const, d.motion),
  };
}

/** Géométrie dérivée de la position : de quel bord le toast arrive / repart. */
export function positionInfo(pos: ToastPosition) {
  const [v, h] = pos.split("-") as ["top" | "bottom", "left" | "center" | "right"];
  return {
    top: v === "top",
    /** −1 = bord gauche, 0 = centre, 1 = bord droit */
    hx: h === "left" ? -1 : h === "right" ? 1 : 0,
    /** −1 = bord haut, 1 = bord bas */
    vy: v === "top" ? -1 : 1,
    originX: h === "left" ? "left" : h === "right" ? "right" : "center",
    originY: v === "top" ? "top" : "bottom",
  };
}
