// queueLayout.svelte.ts — disposition de la file d'attente : liste (défaut) ou grille (direction Studio). Persistée localement.
// En grille : deux dispositions de cellule (cartes : image à gauche, texte à droite ; vignettes : image au-dessus),
// un nombre d'éléments par ligne (automatique ou fixe) et une taille en pourcentage, elles aussi persistées. Titre dans les lignes (RowTitle) : persisté de même.

import { migrateListDefaults } from "./listDefaults";
import { DEFAULT_QUEUE_DISPLAY, displayTokens, sanitizeQueueDisplay, type QueueDisplay } from "./queueDisplayModel";

export type QueueLayout = "list" | "grid";
export type GridStyle = "cards" | "tiles";
/** Sans nombre fixe par ligne : `fixed`, tous les éléments ont la taille du curseur (défaut) ; `auto`, chaque œuvre remplit sa ligne. */
export type GridFit = "fixed" | "auto";
/** Éléments par ligne en grille : 0 = selon la taille (voir GridFit), sinon un nombre fixe. */
export const GRID_COLS_MIN = 2;
export const GRID_COLS_MAX = 10;
/** Taille des éléments en grille, en % de la taille de base (curseur). */
export const GRID_SCALE_MIN = 50;
export const GRID_SCALE_MAX = 200;
export const GRID_SCALE_STEP = 10;
export const GRID_SCALE_DEFAULT = 100;
/**
 * Titre dans les lignes (liste et grille) : `auto` = titre de l'œuvre masqué quand la file est groupée par œuvre
 * (son en-tête le porte), affiché sinon ; `work` = toujours le nom de sortie complet ; `episode` = numéro + titre
 * d'épisode lu dans le nom source, sans l'œuvre ; `none` = jamais le titre de l'œuvre. Affichage seulement.
 */
export type RowTitle = "auto" | "work" | "episode" | "none";
export const ROW_TITLE_OPTIONS: readonly { id: RowTitle; label: string; hint?: string }[] = [
  { id: "auto", label: "Automatique", hint: "masqué si groupé" },
  { id: "work", label: "Titre de l'œuvre" },
  { id: "episode", label: "Titre de l'épisode" },
  { id: "none", label: "Aucun" },
];

export const QUEUE_LAYOUT_STORAGE_KEY = "rencodex.queueLayout";
export const GRID_STYLE_STORAGE_KEY = "rencodex.gridStyle";
/** Ancienne taille S / M / L : lue une fois pour initialiser le curseur. */
export const GRID_SIZE_STORAGE_KEY = "rencodex.gridSize";
export const GRID_SCALE_STORAGE_KEY = "rencodex.gridScale";
export const GRID_COLS_STORAGE_KEY = "rencodex.gridCols";
export const GRID_FIT_STORAGE_KEY = "rencodex.gridFit";
export const ROW_TITLE_STORAGE_KEY = "rencodex.rowTitle";
/** Affichage de la file (colonnes, sous-ligne, miniature, infos et badges de la grille…) : un objet JSON. */
export const QUEUE_DISPLAY_STORAGE_KEY = "rencodex.queueDisplay";

function readDisplay(): QueueDisplay {
  migrateListDefaults();
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(QUEUE_DISPLAY_STORAGE_KEY) : null;
    return sanitizeQueueDisplay(raw ? JSON.parse(raw) : null);
  } catch {
    return sanitizeQueueDisplay(null);
  }
}
/** Jetons d'affichage sur <html data-qd> : la liste, l'en-tête, les vignettes et l'aperçu s'y accrochent en CSS. */
function applyDisplay(d: QueueDisplay) {
  if (typeof document === "undefined") return;
  const t = displayTokens(d);
  if (t.length) document.documentElement.dataset.qd = t.join(" ");
  else delete document.documentElement.dataset.qd;
}

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const v = localStorage.getItem(key);
    return v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback; /* stockage indisponible → valeur par défaut */
  }
}

function readInt(key: string, min: number, max: number, fallback: number, allowZero = false): number {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const v = Math.round(Number(raw));
    if (allowZero && v === 0) return 0;
    return Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  } catch {
    return fallback;
  }
}

/** Taille initiale : le curseur enregistré, sinon l'ancienne taille S / M / L convertie (75 / 100 / 160 %). */
function initialScale(): number {
  const legacy = read(GRID_SIZE_STORAGE_KEY, ["s", "m", "l"], "m");
  const fromLegacy = legacy === "s" ? 70 : legacy === "l" ? 160 : GRID_SCALE_DEFAULT;
  return readInt(GRID_SCALE_STORAGE_KEY, GRID_SCALE_MIN, GRID_SCALE_MAX, fromLegacy);
}

export function clampGridScale(v: number): number {
  const r = Math.round(v / GRID_SCALE_STEP) * GRID_SCALE_STEP;
  return Math.min(GRID_SCALE_MAX, Math.max(GRID_SCALE_MIN, Number.isFinite(r) ? r : GRID_SCALE_DEFAULT));
}

export function clampGridCols(v: number): number {
  const r = Math.round(v);
  if (!Number.isFinite(r) || r <= 0) return 0;
  return Math.min(GRID_COLS_MAX, Math.max(GRID_COLS_MIN, r));
}

function write(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* quota / indisponible : le choix reste en mémoire */
  }
}

class QueueLayoutStore {
  value = $state<QueueLayout>(read(QUEUE_LAYOUT_STORAGE_KEY, ["list", "grid"], "list"));
  gridStyle = $state<GridStyle>(read(GRID_STYLE_STORAGE_KEY, ["cards", "tiles"], "cards"));
  gridScale = $state<number>(initialScale());
  gridCols = $state<number>(readInt(GRID_COLS_STORAGE_KEY, GRID_COLS_MIN, GRID_COLS_MAX, 0, true));
  gridFit = $state<GridFit>(read(GRID_FIT_STORAGE_KEY, ["fixed", "auto"], "fixed"));
  rowTitle = $state<RowTitle>(read(ROW_TITLE_STORAGE_KEY, ["auto", "work", "episode", "none"], "auto"));
  display = $state<QueueDisplay>(readDisplay());

  constructor() {
    applyDisplay(this.display);
  }

  /** Change une partie de l'affichage (fusion superficielle ; les objets de cases sont remplacés en entier). */
  setDisplay(patch: Partial<QueueDisplay>) {
    this.display = sanitizeQueueDisplay({ ...this.display, ...patch });
    write(QUEUE_DISPLAY_STORAGE_KEY, JSON.stringify(this.display));
    applyDisplay(this.display);
  }

  /** Bascule une case d'un groupe (colonnes, sous-ligne, infos ou badges de la grille). */
  toggleDisplay<K extends "listCols" | "subline" | "tileFields" | "tileBadges">(group: K, id: keyof QueueDisplay[K], on: boolean) {
    this.setDisplay({ [group]: { ...this.display[group], [id]: on } } as Partial<QueueDisplay>);
  }

  resetDisplay() {
    this.setDisplay(structuredClone(DEFAULT_QUEUE_DISPLAY));
  }

  set(v: QueueLayout) {
    this.value = v;
    write(QUEUE_LAYOUT_STORAGE_KEY, v);
  }

  setGridStyle(v: GridStyle) {
    this.gridStyle = v;
    write(GRID_STYLE_STORAGE_KEY, v);
  }

  setGridScale(v: number) {
    this.gridScale = clampGridScale(v);
    write(GRID_SCALE_STORAGE_KEY, String(this.gridScale));
  }

  setGridCols(v: number) {
    this.gridCols = clampGridCols(v);
    write(GRID_COLS_STORAGE_KEY, String(this.gridCols));
  }

  /** Largeur des éléments : taille du curseur ou ligne remplie. Annule un nombre fixe par ligne. */
  setGridFit(v: GridFit) {
    this.gridFit = v;
    write(GRID_FIT_STORAGE_KEY, v);
    this.setGridCols(0);
  }

  setRowTitle(v: RowTitle) {
    this.rowTitle = v;
    write(ROW_TITLE_STORAGE_KEY, v);
  }
}

export const queueLayout = new QueueLayoutStore();
