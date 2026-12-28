// queueDisplayModel.ts — réglages d'affichage de la file (liste et grille), logique pure, sans UI ni store.
//
// Ce que l'on voit de chaque fichier, en liste (colonnes, infos de la sous-ligne, miniature, lignes alternées, forme de
// la progression) et en grille (infos sous l'image, format de l'image, badges posés sur l'image, espacement).
// Persisté en un seul objet JSON (queueLayout.svelte.ts) ; valeur absente ou corrompue → défaut, champ par champ.
// Rendu : `displayTokens()` donne des jetons posés sur <html data-qd="…"> ; la liste, l'en-tête de colonnes, les
// vignettes et l'aperçu des Paramètres s'y accrochent en CSS (comme `html.list-one-line`).

/** Colonnes facultatives de la liste (Nom et État sont toujours là). */
export type ListColumnId = "res" | "duration" | "preset" | "size" | "audio" | "subs";
/** Infos de la sous-ligne (mode deux lignes), dans l'ordre d'affichage. */
export type SublineFieldId = "kind" | "episode" | "resolution" | "codec" | "duration" | "container" | "audio";
export type ListThumb = "none" | "capture" | "poster";
export type ListProgress = "bar" | "fill";
/** Infos sous l'image en grille (le titre d'épisode relève de « Titre dans les lignes »). */
export type TileFieldId = "size" | "state" | "gain" | "langs";
export type TileImage = "capture" | "poster";
export type TileBadgeId = "duration" | "resolution" | "codec";
export type GridGap = "tight" | "normal" | "loose";

export interface QueueDisplay {
  listCols: Record<ListColumnId, boolean>;
  subline: Record<SublineFieldId, boolean>;
  listThumb: ListThumb;
  zebra: boolean;
  listProgress: ListProgress;
  tileFields: Record<TileFieldId, boolean>;
  tileImage: TileImage;
  tileBadges: Record<TileBadgeId, boolean>;
  gridGap: GridGap;
}

export const LIST_COLUMNS: readonly { id: ListColumnId; label: string; hint?: string }[] = [
  { id: "res", label: "Résolution", hint: "en mode une ligne" },
  { id: "duration", label: "Durée" },
  { id: "preset", label: "Préréglage" },
  { id: "size", label: "Taille" },
  { id: "audio", label: "Audio" },
  { id: "subs", label: "Sous-titres" },
];
export const SUBLINE_FIELDS: readonly { id: SublineFieldId; label: string }[] = [
  { id: "kind", label: "Type de média" },
  { id: "episode", label: "Saison et épisode" },
  { id: "resolution", label: "Résolution" },
  { id: "codec", label: "Codec vidéo" },
  { id: "duration", label: "Durée" },
  { id: "container", label: "Conteneur" },
  { id: "audio", label: "Codec audio" },
];
export const TILE_FIELDS: readonly { id: TileFieldId; label: string }[] = [
  { id: "size", label: "Taille → sortie estimée" },
  { id: "state", label: "État" },
  { id: "gain", label: "Gain" },
  { id: "langs", label: "Langues" },
];
export const TILE_BADGES: readonly { id: TileBadgeId; label: string }[] = [
  { id: "duration", label: "Durée" },
  { id: "resolution", label: "Résolution" },
  { id: "codec", label: "Codec" },
];
export const LIST_THUMB_OPTIONS: readonly { id: ListThumb; label: string }[] = [
  { id: "none", label: "Aucune" },
  { id: "capture", label: "Capture" },
  { id: "poster", label: "Affiche" },
];
export const LIST_PROGRESS_OPTIONS: readonly { id: ListProgress; label: string }[] = [
  { id: "bar", label: "Barre" },
  { id: "fill", label: "Ligne remplie" },
];
export const TILE_IMAGE_OPTIONS: readonly { id: TileImage; label: string }[] = [
  { id: "capture", label: "Capture 16:9" },
  { id: "poster", label: "Affiche 2:3" },
];
export const GRID_GAP_OPTIONS: readonly { id: GridGap; label: string }[] = [
  { id: "tight", label: "Serré" },
  { id: "normal", label: "Normal" },
  { id: "loose", label: "Aéré" },
];

export const DEFAULT_QUEUE_DISPLAY: QueueDisplay = {
  listCols: { res: true, duration: false, preset: false, size: true, audio: true, subs: true },
  subline: { kind: true, episode: true, resolution: true, codec: true, duration: true, container: true, audio: true },
  listThumb: "capture",
  zebra: false,
  listProgress: "bar",
  tileFields: { size: true, state: true, gain: true, langs: true },
  tileImage: "capture",
  tileBadges: { duration: true, resolution: false, codec: false },
  gridGap: "normal",
};

function flags<K extends string>(raw: unknown, def: Record<K, boolean>): Record<K, boolean> {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...def };
  for (const k of Object.keys(def) as K[]) if (typeof src[k] === "boolean") out[k] = src[k] as boolean;
  return out;
}
function pick<T extends string>(v: unknown, allowed: readonly { id: T }[], def: T): T {
  return allowed.some((o) => o.id === v) ? (v as T) : def;
}

/** Valeur lue (JSON parsé, ou n'importe quoi) → réglages complets ; tout champ invalide reprend sa valeur par défaut. */
export function sanitizeQueueDisplay(raw: unknown): QueueDisplay {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_QUEUE_DISPLAY;
  return {
    listCols: flags(r.listCols, d.listCols),
    subline: flags(r.subline, d.subline),
    listThumb: pick(r.listThumb, LIST_THUMB_OPTIONS, d.listThumb),
    zebra: typeof r.zebra === "boolean" ? r.zebra : d.zebra,
    listProgress: pick(r.listProgress, LIST_PROGRESS_OPTIONS, d.listProgress),
    tileFields: flags(r.tileFields, d.tileFields),
    tileImage: pick(r.tileImage, TILE_IMAGE_OPTIONS, d.tileImage),
    tileBadges: flags(r.tileBadges, d.tileBadges),
    gridGap: pick(r.gridGap, GRID_GAP_OPTIONS, d.gridGap),
  };
}

/** Réglages identiques aux valeurs par défaut (« Rétablir » grisé). */
export function isDefaultQueueDisplay(d: QueueDisplay): boolean {
  return JSON.stringify(d) === JSON.stringify(DEFAULT_QUEUE_DISPLAY);
}

/**
 * Jetons posés sur <html data-qd="…"> : seuls les écarts utiles au CSS.
 *   col-<id>-off / col-<id>-on  colonne masquée (visible par défaut) / affichée (masquée par défaut)
 *   thumb-capture · thumb-poster · zebra · prog-fill
 *   tile-<champ>-off · tile-poster · badge-<id>-on / badge-<id>-off · gap-tight · gap-loose
 */
export function displayTokens(d: QueueDisplay): string[] {
  const t: string[] = [];
  for (const c of LIST_COLUMNS) {
    const def = DEFAULT_QUEUE_DISPLAY.listCols[c.id];
    if (d.listCols[c.id] !== def) t.push(`col-${c.id}-${d.listCols[c.id] ? "on" : "off"}`);
  }
  if (d.listThumb !== "none") t.push(`thumb-${d.listThumb}`);
  if (d.zebra) t.push("zebra");
  if (d.listProgress === "fill") t.push("prog-fill");
  for (const f of TILE_FIELDS) if (!d.tileFields[f.id]) t.push(`tile-${f.id}-off`);
  if (d.tileImage === "poster") t.push("tile-poster");
  for (const b of TILE_BADGES) {
    const def = DEFAULT_QUEUE_DISPLAY.tileBadges[b.id];
    if (d.tileBadges[b.id] !== def) t.push(`badge-${b.id}-${d.tileBadges[b.id] ? "on" : "off"}`);
  }
  if (d.gridGap !== "normal") t.push(`gap-${d.gridGap}`);
  return t;
}
