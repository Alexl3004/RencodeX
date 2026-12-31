// noticePrefsModel.ts — réglages des messages flottants de l'app (NoticeBar : « Chemin copié », « 3 fichiers
// retirés · Annuler »). Logique pure → testable seule.
// Stockés dans AppearanceSettings.notice : persistance, export/import de config et réinitialisation héritent de ceux
// de l'apparence (comme les alertes codec).

/** Coin ou bord de la fenêtre où le message apparaît. */
export type NoticePosition = "bottom-left" | "bottom-center" | "bottom-right" | "top-center" | "top-right";
export const NOTICE_POSITIONS: readonly { id: NoticePosition; label: string }[] = [
  { id: "bottom-left", label: "En bas à gauche" },
  { id: "bottom-center", label: "En bas au centre" },
  { id: "bottom-right", label: "En bas à droite" },
  { id: "top-center", label: "En haut au centre" },
  { id: "top-right", label: "En haut à droite" },
];

export type NoticeWidth = "compact" | "normal" | "wide";
export const NOTICE_WIDTHS: readonly { id: NoticeWidth; label: string }[] = [
  { id: "compact", label: "Étroit" },
  { id: "normal", label: "Normal" },
  { id: "wide", label: "Large" },
];

export interface NoticePrefs {
  /** Messages d'information (sans action) : « Chemin copié », « Aucun fichier renommé »… */
  info: boolean;
  /** Messages avec action (« Annuler ») : coupés, l'action d'annulation n'est plus proposée. */
  withAction: boolean;
  /** Durée d'affichage d'un message simple, en ms. */
  ms: number;
  /** Durée d'affichage d'un message avec action, en ms. */
  actionMs: number;
  /** Rester affiché jusqu'à fermeture (ignore les durées). */
  sticky: boolean;
  /** Suspendre la disparition tant que le pointeur ou le focus est sur le message. */
  pauseOnHover: boolean;
  position: NoticePosition;
  width: NoticeWidth;
  /** Coche devant un message annulable. */
  showIcon: boolean;
  /** Bouton de fermeture (×). */
  showClose: boolean;
}

export const NOTICE_MS_RANGE = { min: 1000, max: 20000, step: 500 } as const;
export const NOTICE_ACTION_MS_RANGE = { min: 3000, max: 30000, step: 1000 } as const;

export const DEFAULT_NOTICE_PREFS: NoticePrefs = {
  info: true,
  withAction: true,
  ms: 4000,
  actionMs: 15000,
  sticky: false,
  pauseOnHover: true,
  position: "bottom-left",
  width: "normal",
  showIcon: true,
  showClose: true,
};

const clampStep = (v: unknown, r: { min: number; max: number; step: number }, d: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : d;
  return Math.min(r.max, Math.max(r.min, Math.round(n / r.step) * r.step));
};

/** Normalise des réglages lus du disque ou importés : valeur inconnue → défaut. */
export function sanitizeNoticePrefs(raw: unknown): NoticePrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_NOTICE_PREFS;
  const bool = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    info: bool(p.info, d.info),
    withAction: bool(p.withAction, d.withAction),
    ms: clampStep(p.ms, NOTICE_MS_RANGE, d.ms),
    actionMs: clampStep(p.actionMs, NOTICE_ACTION_MS_RANGE, d.actionMs),
    sticky: bool(p.sticky, d.sticky),
    pauseOnHover: bool(p.pauseOnHover, d.pauseOnHover),
    position: NOTICE_POSITIONS.some((x) => x.id === p.position) ? (p.position as NoticePosition) : d.position,
    width: NOTICE_WIDTHS.some((x) => x.id === p.width) ? (p.width as NoticeWidth) : d.width,
    showIcon: bool(p.showIcon, d.showIcon),
    showClose: bool(p.showClose, d.showClose),
  };
}

/** Durée retenue pour un message (`null` = reste affiché). Une durée passée explicitement par l'appelant prime. */
export function noticeDuration(prefs: NoticePrefs, hasAction: boolean, explicitMs?: number): number | null {
  if (prefs.sticky) return null;
  return explicitMs ?? (hasAction ? prefs.actionMs : prefs.ms);
}

/** Le message doit-il s'afficher ? (catégorie coupée → non). */
export function noticeAllowed(prefs: NoticePrefs, hasAction: boolean): boolean {
  return hasAction ? prefs.withAction : prefs.info;
}
