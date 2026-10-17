// trackEdits.ts
// Corrections manuelles par piste d'un fichier : ordre de sortie, titre, drapeaux « défaut » / « forcé ».
// Pur (aucune dépendance Svelte / Tauri) → testable seul.
//
// ⚠ Pendant Rust : `order_streams`, `track_title_edit_args` et `merge_dispositions` dans
//   `services/media.rs`. Même sémantique des deux côtés :
//   - l'ordre cite des index de flux SOURCE ; les pistes non citées suivent, dans l'ordre de la source ;
//   - un champ absent d'une correction = « ne rien changer » (les règles automatiques restent maîtres) ;
//   - une piste « par défaut » désignée à la main est la SEULE du type (audio / sous-titres) ;
//   - `included` (case à cocher) l'emporte sur la règle de langue ; absent = règle de langue.

import type { FileTrackEdits, StreamInfo, StreamExtra, TrackEdit } from "../types";

export type TrackKind = "audio" | "subtitle";

export const EMPTY_TRACK_EDITS: FileTrackEdits = Object.freeze({
  edits: {},
  audio_order: [],
  sub_order: [],
}) as FileTrackEdits;

/** Copie profonde (le brouillon du panneau ne doit jamais partager d'objets avec le store). */
export function cloneTrackEdits(t: FileTrackEdits | undefined | null): FileTrackEdits {
  if (!t) return { edits: {}, audio_order: [], sub_order: [] };
  return {
    edits: Object.fromEntries(Object.entries(t.edits).map(([k, v]) => [k, { ...v }])),
    audio_order: [...t.audio_order],
    sub_order: [...t.sub_order],
  };
}

const hasField = (e: TrackEdit): boolean =>
  e.title !== undefined || e.default !== undefined || e.forced !== undefined || e.included !== undefined;

/** Un fichier sans aucune correction ? (les clés ne portant que des champs vides comptent pour rien) */
export function isEmptyTrackEdits(t: FileTrackEdits | undefined | null): boolean {
  if (!t) return true;
  const hasEdit = Object.values(t.edits).some(
    hasField,
  );
  return !hasEdit && t.audio_order.length === 0 && t.sub_order.length === 0;
}

/** Nombre de pistes touchées (ordre déplacé compris) — pour les badges. */
export function trackEditCount(t: FileTrackEdits | undefined | null): number {
  if (!t) return 0;
  const touched = Object.values(t.edits).filter(
    hasField,
  ).length;
  return touched + (t.audio_order.length ? 1 : 0) + (t.sub_order.length ? 1 : 0);
}

/** Index de flux des pistes d'un type, dans l'ordre voulu (miroir de `order_streams`). */
export function orderedIndexes(
  streams: readonly StreamInfo[],
  kind: TrackKind,
  order: readonly number[],
): number[] {
  const rest = streams.filter((s) => s.codec_type === kind).map((s) => s.index);
  const out: number[] = [];
  for (const idx of order) {
    const pos = rest.indexOf(idx);
    if (pos !== -1) out.push(...rest.splice(pos, 1));
  }
  return [...out, ...rest];
}

/** Déplace l'élément `from` à la position `to` (bornée). Renvoie une nouvelle liste. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const target = Math.max(0, Math.min(out.length - 1, to));
  const [item] = out.splice(from, 1);
  out.splice(target, 0, item);
  return out;
}

export function sameOrder(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Retire les champs vides d'une correction ; `null` si elle ne change plus rien. */
export function pruneEdit(e: TrackEdit): TrackEdit | null {
  const out: TrackEdit = {};
  if (e.title !== undefined) out.title = e.title;
  if (e.default !== undefined) out.default = e.default;
  if (e.forced !== undefined) out.forced = e.forced;
  if (e.included !== undefined) out.included = e.included;
  return Object.keys(out).length ? out : null;
}

/** Fusionne `patch` dans la correction de la piste `index` (une valeur `undefined` retire le champ). */
export function patchEdit(t: FileTrackEdits, index: number, patch: Partial<TrackEdit>): FileTrackEdits {
  const key = String(index);
  const merged: TrackEdit = { ...(t.edits[key] ?? {}) };
  for (const [k, v] of Object.entries(patch) as [keyof TrackEdit, unknown][]) {
    if (v === undefined) delete merged[k];
    else (merged as Record<string, unknown>)[k] = v;
  }
  const edits = { ...t.edits };
  const pruned = pruneEdit(merged);
  if (pruned) edits[key] = pruned;
  else delete edits[key];
  return { ...t, edits };
}

/**
 * Désigne (`on`) ou retire le drapeau « par défaut » d'une piste.
 * Désigner une piste l'impose à elle seule : les autres pistes de `siblings` reçoivent un « non »
 * explicite — sans quoi une règle automatique pourrait en laisser une deuxième « par défaut ».
 */
export function setDefaultFlag(
  t: FileTrackEdits,
  index: number,
  on: boolean,
  siblings: readonly number[],
): FileTrackEdits {
  let next = patchEdit(t, index, { default: on });
  if (on) {
    for (const other of siblings) {
      if (other !== index) next = patchEdit(next, other, { default: false });
    }
  }
  return next;
}

/** Normalise avant stockage : ordre identique à la source → vide ; corrections vides retirées. */
export function normalizeTrackEdits(t: FileTrackEdits, streams: readonly StreamInfo[]): FileTrackEdits {
  const edits: Record<string, TrackEdit> = {};
  for (const [k, v] of Object.entries(t.edits)) {
    const pruned = pruneEdit(v);
    if (pruned) edits[k] = pruned;
  }
  const natural = (kind: TrackKind) => orderedIndexes(streams, kind, []);
  const audio_order = sameOrder(orderedIndexes(streams, "audio", t.audio_order), natural("audio"))
    ? []
    : orderedIndexes(streams, "audio", t.audio_order);
  const sub_order = sameOrder(orderedIndexes(streams, "subtitle", t.sub_order), natural("subtitle"))
    ? []
    : orderedIndexes(streams, "subtitle", t.sub_order);
  return { edits, audio_order, sub_order };
}

/** Pistes d'un type retenues par la seule règle de langue (sans les cases cochées à la main). */
export function autoIncludedIndexes(
  streams: readonly StreamInfo[],
  kind: TrackKind,
  selected: ReadonlySet<string>,
  langOverrides: Readonly<Record<string, string>> | undefined,
): Set<number> {
  const out = new Set<number>();
  for (const s of streams) {
    if (s.codec_type !== kind) continue;
    const lang = langOverrides?.[s.index] ?? langOverrides?.[String(s.index)] ?? s.language;
    if (selected.has(lang)) out.add(s.index);
  }
  return out;
}

/**
 * Pistes d'un fichier actuellement dans la sortie, index de flux : la case cochée à la main
 * (`edits`) l'emporte, sinon la langue effective doit être cochée. Miroir de `manual_include`.
 */
export function includedIndexes(
  streams: readonly StreamInfo[],
  kind: TrackKind,
  selected: ReadonlySet<string>,
  langOverrides: Readonly<Record<string, string>> | undefined,
  edits?: FileTrackEdits | null,
): Set<number> {
  const out = autoIncludedIndexes(streams, kind, selected, langOverrides);
  for (const s of streams) {
    if (s.codec_type !== kind) continue;
    const manual = edits?.edits[String(s.index)]?.included;
    if (manual === true) out.add(s.index);
    else if (manual === false) out.delete(s.index);
  }
  return out;
}

/**
 * Coche / décoche une piste. Revenir à ce que la règle de langue donnerait retire la
 * correction (la règle automatique reprend la main) ; sinon le choix est figé.
 */
export function setIncluded(
  t: FileTrackEdits,
  index: number,
  on: boolean,
  auto: ReadonlySet<number>,
): FileTrackEdits {
  return patchEdit(t, index, { included: on === auto.has(index) ? undefined : on });
}

/** Rend toutes les cases d'un type à la règle automatique. */
export function clearIncluded(t: FileTrackEdits, streams: readonly StreamInfo[], kind: TrackKind): FileTrackEdits {
  let next = t;
  for (const s of streams) {
    if (s.codec_type === kind && next.edits[String(s.index)]?.included !== undefined) {
      next = patchEdit(next, s.index, { included: undefined });
    }
  }
  return next;
}

/** Drapeaux de la source pour une piste ; `undefined` si l'analyse ne les contient pas. */
export function sourceFlags(
  extras: readonly StreamExtra[] | undefined,
  index: number,
): { default?: boolean; forced?: boolean } {
  const e = extras?.find((x) => x.index === index);
  return { default: e?.default_flag, forced: e?.forced_flag };
}

/** Valeur affichée d'un drapeau : correction manuelle, sinon drapeau de la source, sinon « non ». */
export function shownFlag(
  edit: TrackEdit | undefined,
  field: "default" | "forced",
  source: { default?: boolean; forced?: boolean },
): boolean {
  return edit?.[field] ?? source[field] ?? false;
}
