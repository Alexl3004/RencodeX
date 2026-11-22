// motionModel.ts — réglages d'animation de l'interface (Paramètres › Apparence › Animations).
// Modèle pur (aucune dépendance Svelte / Tauri / DOM) → testable seul.
// Stockés dans AppearanceSettings.motion : persistance, export/import de config et
// réinitialisation héritent de ceux de l'apparence. Application au DOM : appearance.svelte.ts.
//
// Principe :
//  • un NIVEAU global (Complet / Réduit / Aucun) qui plafonne tout le reste ;
//  • une VITESSE globale (Rapide / Normale / Lente) → variable CSS `--motion-scale`,
//    par laquelle app.css multiplie toutes les durées de transition / d'animation ;
//  • un réglage par famille d'animation (onglets, barre latérale, modales, menus,
//    survol, barres de progression, pulsations, surlignage de recherche, défilement).
// `resolveMotion()` applique le plafond du niveau : l'interface (CSS + JS) ne lit
// jamais les préférences brutes, uniquement la valeur résolue.

export type MotionLevel = "full" | "reduced" | "none";
export type MotionSpeed = "fast" | "normal" | "slow";
/** "system" = respecte « Réduire les animations » de Windows ; "always" = anime malgré ce réglage. */
export type MotionOs = "system" | "always";
export type TabAnim = "none" | "fade" | "slide";
export type SurfaceAnim = "none" | "fade" | "zoom";
export type HitStyle = "none" | "fade" | "flash" | "solid";
export type HitDuration = "short" | "normal" | "long";
/** Listes : « slide » = fondu + déplacement des voisins (et zoom léger hors tableau). */
export type ListAnim = "none" | "fade" | "slide";
export type ListDuration = "short" | "normal" | "long";

export interface MotionPrefs {
  /** Plafond global : « Réduit » retire les mouvements (glissement, zoom, pulsation, défilement animé), « Aucun » coupe tout. */
  level: MotionLevel;
  /** Vitesse globale : multiplie toutes les durées. */
  speed: MotionSpeed;
  /** Réaction à « Réduire les animations » de Windows. */
  os: MotionOs;
  /** Défilement animé (liste de fichiers, recherche dans les paramètres, éditeur de thème). */
  smoothScroll: boolean;
  /** Animation à l'affichage d'un onglet principal. */
  tab: TabAnim;
  /** Barre latérale : largeur animée au repli / dépliage, ou bascule instantanée. */
  sidebar: boolean;
  /** Animation d'ouverture des fenêtres (modales). */
  modal: SurfaceAnim;
  /** Animation d'ouverture des menus contextuels. */
  menu: SurfaceAnim;
  /** Transitions au survol des boutons, lignes et liens. */
  hover: boolean;
  /** Largeur des barres de progression animée (sinon : saut direct). */
  progress: boolean;
  /** Indicateurs pulsants (point d'état de la barre du haut et du bandeau de progression). */
  pulse: boolean;
  /** Style du surlignage après une recherche dans les paramètres. */
  hit: HitStyle;
  hitDuration: HitDuration;
  /** Lignes du tableau de fichiers : retrait, tri, filtre, réordonnancement. */
  table: ListAnim;
  /** Listes des paramètres (exclusions, sources personnalisées…) : ajout et retrait d'éléments. */
  list: ListAnim;
  /** Durée de base des animations de listes (avant la vitesse globale). */
  listDuration: ListDuration;
}

export const DEFAULT_MOTION: MotionPrefs = {
  level: "full",
  speed: "normal",
  os: "system",
  smoothScroll: true,
  tab: "slide",
  sidebar: true,
  modal: "fade",
  menu: "zoom",
  hover: true,
  progress: true,
  pulse: true,
  hit: "fade",
  hitDuration: "normal",
  table: "fade",
  list: "slide",
  listDuration: "normal",
};

export const MOTION_LEVELS = ["full", "reduced", "none"] as const;
export const MOTION_SPEEDS = ["fast", "normal", "slow"] as const;
export const TAB_ANIMS = ["none", "fade", "slide"] as const;
export const SURFACE_ANIMS = ["none", "fade", "zoom"] as const;
export const HIT_STYLES = ["none", "fade", "flash", "solid"] as const;
export const HIT_DURATIONS = ["short", "normal", "long"] as const;
export const LIST_ANIMS = ["none", "fade", "slide"] as const;
export const LIST_DURATIONS = ["short", "normal", "long"] as const;

/** Multiplicateur appliqué aux durées (même échelle que l'ancien réglage des notifications, avant la vitesse globale). */
export const MOTION_SPEED_FACTOR: Record<MotionSpeed, number> = { fast: 0.8, normal: 1, slow: 1.6 }  // Rapide : 0,8 (à 0,6 les fondus de 120 ms devenaient imperceptibles);
/** Durée du surlignage de recherche, en millisecondes. */
export const HIT_DURATION_MS: Record<HitDuration, number> = { short: 1200, normal: 1800, long: 3200 };
/** Durée de base des animations de listes, en millisecondes. */
export const LIST_DURATION_MS: Record<ListDuration, number> = { short: 120, normal: 200, long: 350 };

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);

/**
 * Réglages valides à partir de n'importe quoi (stockage ancien, corrompu, partiel).
 * `legacy` : ancien réglage des notifications (`toast.speed` / `toast.motion`), repris à la
 * première lecture pour ne pas perdre le choix de l'utilisateur.
 */
export function sanitizeMotion(raw: unknown, legacy?: unknown): MotionPrefs {
  const d = DEFAULT_MOTION;
  const lg = legacy && typeof legacy === "object" ? (legacy as Record<string, unknown>) : {};
  const seeded: MotionPrefs = {
    ...d,
    speed: pick(lg.speed, MOTION_SPEEDS, d.speed),
    os: pick(lg.motion, ["system", "always"] as const, d.os),
  };
  if (!raw || typeof raw !== "object") return seeded;
  const r = raw as Record<string, unknown>;
  return {
    level:        pick(r.level, MOTION_LEVELS, d.level),
    speed:        pick(r.speed, MOTION_SPEEDS, seeded.speed),
    os:           pick(r.os, ["system", "always"] as const, seeded.os),
    smoothScroll: bool(r.smoothScroll, d.smoothScroll),
    tab:          pick(r.tab, TAB_ANIMS, d.tab),
    sidebar:      bool(r.sidebar, d.sidebar),
    modal:        pick(r.modal, SURFACE_ANIMS, d.modal),
    menu:         pick(r.menu, SURFACE_ANIMS, d.menu),
    hover:        bool(r.hover, d.hover),
    progress:     bool(r.progress, d.progress),
    pulse:        bool(r.pulse, d.pulse),
    hit:          pick(r.hit, HIT_STYLES, d.hit),
    hitDuration:  pick(r.hitDuration, HIT_DURATIONS, d.hitDuration),
    table:        pick(r.table, LIST_ANIMS, d.table),
    list:         pick(r.list, LIST_ANIMS, d.list),
    listDuration: pick(r.listDuration, LIST_DURATIONS, d.listDuration),
  };
}

/** Réglages réellement appliqués, une fois le plafond du niveau pris en compte. */
export interface ResolvedMotion {
  level: MotionLevel;
  /** Multiplicateur de durée (0 = tout instantané). */
  scale: number;
  smoothScroll: boolean;
  tab: TabAnim;
  sidebar: boolean;
  modal: SurfaceAnim;
  menu: SurfaceAnim;
  hover: boolean;
  progress: boolean;
  pulse: boolean;
  hit: HitStyle;
  hitMs: number;
  table: ListAnim;
  list: ListAnim;
  /** Durée de base des animations de listes, en ms. */
  listMs: number;
}

export function resolveMotion(p: MotionPrefs): ResolvedMotion {
  const base = MOTION_SPEED_FACTOR[p.speed];
  const hitMs = HIT_DURATION_MS[p.hitDuration];
  const listMs = LIST_DURATION_MS[p.listDuration];

  if (p.level === "none") {
    return {
      level: "none", scale: 0, smoothScroll: false, tab: "none", sidebar: false,
      modal: "none", menu: "none", hover: false, progress: false, pulse: false,
      hit: "none", hitMs, table: "none", list: "none", listMs,
    };
  }

  if (p.level === "reduced") {
    // Plus de déplacement ni de zoom : fondus et retours d'état seulement.
    return {
      level: "reduced", scale: base, smoothScroll: false,
      tab: p.tab === "slide" ? "fade" : p.tab,
      sidebar: false,
      modal: p.modal === "zoom" ? "fade" : p.modal,
      menu: p.menu === "zoom" ? "fade" : p.menu,
      hover: p.hover, progress: p.progress, pulse: false,
      hit: p.hit === "flash" ? "fade" : p.hit, hitMs,
      table: p.table === "slide" ? "fade" : p.table,
      list: p.list === "slide" ? "fade" : p.list,
      listMs,
    };
  }

  return {
    level: "full", scale: base, smoothScroll: p.smoothScroll, tab: p.tab, sidebar: p.sidebar,
    modal: p.modal, menu: p.menu, hover: p.hover, progress: p.progress, pulse: p.pulse,
    hit: p.hit, hitMs, table: p.table, list: p.list, listMs,
  };
}

/** Variables CSS posées sur <html> (`--motion-scale` est lue par toutes les durées de app.css). */
export function motionCssVars(r: ResolvedMotion): Record<string, string> {
  return {
    "--motion-scale": String(r.scale),
    "--hit-duration": `${r.hitMs}ms`,
  };
}

/** Attributs `data-*` posés sur <html> : app.css s'en sert pour activer / couper chaque famille. */
export function motionAttrs(r: ResolvedMotion): Record<string, string> {
  return {
    "data-motion":        r.level,
    "data-m-tab":         r.tab,
    "data-m-sidebar":     r.sidebar ? "animated" : "instant",
    "data-m-modal":       r.modal,
    "data-m-menu":        r.menu,
    "data-m-hover":       r.hover ? "animated" : "instant",
    "data-m-progress":    r.progress ? "smooth" : "instant",
    "data-m-pulse":       r.pulse ? "on" : "off",
    "data-m-hit":         r.hit,
    "data-smooth-scroll": r.smoothScroll ? "on" : "off",
    "data-hit-ms":        String(r.hitMs),
  };
}
