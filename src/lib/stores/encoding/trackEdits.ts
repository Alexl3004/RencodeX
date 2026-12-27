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

import type { AudioCodec, FileTrackEdits, StreamInfo, StreamExtra, TrackEdit } from "../types";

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

/**
 * Copie sans les décalages de synchronisation (`audio_delay_ms`, `sub_delay_ms`).
 * Un calage se règle à l'oreille sur UN fichier : deux épisodes de même structure n'ont pas
 * forcément le même décalage. Les autres corrections (ordre, titres, drapeaux…) sont conservées ;
 * une piste qui n'avait que le décalage disparaît de la copie.
 */
export function stripSyncDelays(t: FileTrackEdits | undefined | null): FileTrackEdits {
  const copy = cloneTrackEdits(t);
  const edits: Record<string, TrackEdit> = {};
  for (const [k, v] of Object.entries(copy.edits)) {
    const kept = pruneEdit({ ...v, audio_delay_ms: undefined, sub_delay_ms: undefined });
    if (kept) edits[k] = kept;
  }
  return { ...copy, edits };
}

/**
 * Reporte sur `dst` les décalages de synchronisation déjà réglés sur `from` (le fichier cible).
 * Complément de `stripSyncDelays` : recopier des corrections REMPLACE celles de la cible, mais ses
 * propres décalages ne doivent pas être perdus au passage.
 */
export function keepSyncDelays(dst: FileTrackEdits, from: FileTrackEdits | undefined | null): FileTrackEdits {
  if (!from) return dst;
  const edits: Record<string, TrackEdit> = { ...dst.edits };
  for (const [k, v] of Object.entries(from.edits)) {
    if (!v.audio_delay_ms && !v.sub_delay_ms) continue;
    const merged = pruneEdit({ ...(edits[k] ?? {}), audio_delay_ms: v.audio_delay_ms, sub_delay_ms: v.sub_delay_ms });
    if (merged) edits[k] = merged;
  }
  return { ...dst, edits };
}

const hasField = (e: TrackEdit): boolean =>
  e.title !== undefined ||
  e.default !== undefined ||
  e.forced !== undefined ||
  e.hearing_impaired !== undefined ||
  e.visual_impaired !== undefined ||
  e.commentary !== undefined ||
  e.original !== undefined ||
  e.included !== undefined ||
  e.audio_action !== undefined ||
  e.audio_codec !== undefined ||
  e.audio_delay_ms !== undefined ||
  e.sub_delay_ms !== undefined ||
  e.normalize !== undefined ||
  e.language !== undefined;

/**
 * Copie sans les choix de sélection faits à la main (gardée / retirée, par défaut, forcée) : la règle automatique
 * reprend la main. Titres, langues, ordre et décalages sont conservés.
 */
export function stripSelection(t: FileTrackEdits | undefined | null): FileTrackEdits {
  const copy = cloneTrackEdits(t);
  const edits: Record<string, TrackEdit> = {};
  for (const [k, v] of Object.entries(copy.edits)) {
    const kept = pruneEdit({ ...v, included: undefined, default: undefined, forced: undefined });
    if (kept) edits[k] = kept;
  }
  return { ...copy, edits };
}

/** Au moins une piste gardée, retirée, mise par défaut ou forcée à la main ? */
export function hasSelectionEdits(t: FileTrackEdits | undefined | null): boolean {
  return Object.values(t?.edits ?? {}).some((e) => e.included !== undefined || e.default !== undefined || e.forced !== undefined);
}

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
  if (e.hearing_impaired !== undefined) out.hearing_impaired = e.hearing_impaired;
  if (e.visual_impaired !== undefined) out.visual_impaired = e.visual_impaired;
  if (e.commentary !== undefined) out.commentary = e.commentary;
  if (e.original !== undefined) out.original = e.original;
  if (e.included !== undefined) out.included = e.included;
  if (e.audio_action !== undefined) out.audio_action = e.audio_action;
  if (e.audio_codec !== undefined) out.audio_codec = e.audio_codec;
  // Un décalage nul ne change rien : on ne le stocke pas.
  if (e.audio_delay_ms !== undefined && e.audio_delay_ms !== 0) out.audio_delay_ms = e.audio_delay_ms;
  if (e.sub_delay_ms !== undefined && e.sub_delay_ms !== 0) out.sub_delay_ms = e.sub_delay_ms;
  if (e.normalize !== undefined) out.normalize = e.normalize;
  if (e.language !== undefined) out.language = e.language;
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
 * Langues gardées d'un type de piste : `wanted`, sauf si AUCUNE piste du fichier n'y correspond ; toutes les langues du
 * fichier sont alors gardées (`unmatched: true`). Décidé ici, une fois, pour l'interface, le nom de sortie et le job :
 * le backend reçoit les langues déjà résolues. Une piste cochée à la main montre un choix : le repli ne s'applique pas.
 */
export function resolveUnmatchedLangs(
  streams: readonly StreamInfo[],
  kind: TrackKind,
  wanted: ReadonlySet<string>,
  langOverrides: Readonly<Record<string, string>> | undefined,
  edits?: FileTrackEdits | null,
): { langs: Set<string>; unmatched: boolean } {
  const present = new Set<string>();
  for (const s of streams) {
    if (s.codec_type !== kind) continue;
    const lang = langOverrides?.[String(s.index)] ?? s.language;
    if (wanted.has(lang) || edits?.edits[String(s.index)]?.included === true) return { langs: new Set(wanted), unmatched: false };
    present.add(lang);
  }
  return present.size > 0 ? { langs: present, unmatched: true } : { langs: new Set(wanted), unmatched: false };
}

/**
 * Pistes audio réellement écrites dans la sortie. Même règle que le backend (`ffmpeg_args`, repli audio) : aucune piste
 * retenue ET aucune case audio modifiée à la main → FFmpeg garde TOUTES les pistes audio. Décocher volontairement toutes
 * les pistes donne en revanche une sortie sans audio.
 */
export function outputAudioIndexes(
  streams: readonly StreamInfo[],
  included: ReadonlySet<number>,
  edits?: FileTrackEdits | null,
): Set<number> {
  const audio = streams.filter((s) => s.codec_type === "audio");
  const manual = audio.some((s) => edits?.edits[String(s.index)]?.included !== undefined);
  return included.size === 0 && !manual ? new Set(audio.map((s) => s.index)) : new Set(included);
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

/**
 * Changement de langue d'UNE piste : la règle de langue (`autoIncludedIndexes`) change avec elle,
 * donc une piste cochée à la main ou par la règle pourrait sortir de la sortie sans que
 * l'utilisateur l'ait demandé. On fige donc l'état voulu (`on`) par rapport à la NOUVELLE règle :
 * si `on` coïncide avec ce que la nouvelle langue donnerait, la correction est retirée.
 */
export function keepIncludedOnLangChange(
  t: FileTrackEdits,
  streams: readonly StreamInfo[],
  kind: TrackKind,
  index: number,
  on: boolean,
  selected: ReadonlySet<string>,
  langOverrides: Readonly<Record<string, string>> | undefined,
  newLang: string,
): FileTrackEdits {
  const nextOverrides = { ...(langOverrides ?? {}), [index]: newLang };
  return setIncluded(t, index, on, autoIncludedIndexes(streams, kind, selected, nextOverrides));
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

// ── Drapeaux d'attribut (SDH, audiodescription, commentaire, langue originale) ──
// ⚠ Pendant Rust : `manual_extra_flags` / `merge_dispositions_ext` dans `services/media/ffmpeg_args.rs`
//   (`-disposition:<a|s>:N +hearing_impaired…`, écrits dans la MÊME valeur que défaut / forcé).
//   Mêmes règles que « forcé » : absent = flag de la source conservé ; retomber sur la valeur de la
//   source retire la correction.

export type AttrFlag = "hearing_impaired" | "visual_impaired" | "commentary" | "original";

/** Ordre d'affichage ; `source` = champ du `StreamExtra` ; `kinds` = types de pistes concernés. */
export const ATTR_FLAGS: readonly {
  field: AttrFlag;
  source: "hearing_impaired_flag" | "visual_impaired_flag" | "comment_flag" | "original_flag";
  label: string;
  short: string;
  hint: string;
  kinds: readonly TrackKind[];
}[] = [
  {
    field: "hearing_impaired",
    source: "hearing_impaired_flag",
    label: "Sourds et malentendants",
    short: "SDH",
    hint: "Sous-titres pour sourds et malentendants (dialogues + bruitages)",
    kinds: ["subtitle"],
  },
  {
    field: "visual_impaired",
    source: "visual_impaired_flag",
    label: "Audiodescription",
    short: "AD",
    hint: "Piste décrivant l'action pour les aveugles et malvoyants",
    kinds: ["audio"],
  },
  {
    field: "commentary",
    source: "comment_flag",
    label: "Commentaire",
    short: "Commentaire",
    hint: "Commentaire du réalisateur, des acteurs…",
    kinds: ["audio", "subtitle"],
  },
  {
    field: "original",
    source: "original_flag",
    label: "Langue originale",
    short: "VO",
    hint: "Piste dans la langue originale de l'œuvre",
    kinds: ["audio", "subtitle"],
  },
];

/** Drapeaux d'attribut applicables à un type de piste. */
export function attrFlagsFor(kind: string): typeof ATTR_FLAGS {
  return ATTR_FLAGS.filter((a) => (a.kinds as readonly string[]).includes(kind));
}

/** Drapeau d'attribut de la source pour une piste ; `undefined` si l'analyse ne le contient pas. */
export function sourceAttrFlag(
  extras: readonly StreamExtra[] | undefined,
  index: number,
  attr: AttrFlag,
): boolean | undefined {
  const def = ATTR_FLAGS.find((a) => a.field === attr);
  const e = extras?.find((x) => x.index === index);
  return def ? e?.[def.source] : undefined;
}

/** Valeur affichée d'un drapeau d'attribut : correction manuelle, sinon source, sinon « non ». */
export function shownAttrFlag(
  edit: TrackEdit | undefined,
  attr: AttrFlag,
  extras: readonly StreamExtra[] | undefined,
  index: number,
): boolean {
  return edit?.[attr] ?? sourceAttrFlag(extras, index, attr) ?? false;
}

/** Impose / retire un drapeau d'attribut ; la valeur de la source retire la correction. */
export function setAttrFlag(
  t: FileTrackEdits,
  index: number,
  attr: AttrFlag,
  on: boolean,
  extras: readonly StreamExtra[] | undefined,
): FileTrackEdits {
  const src = sourceAttrFlag(extras, index, attr) ?? false;
  return patchEdit(t, index, { [attr]: on === src ? undefined : on });
}

/** Impose / retire un drapeau d'attribut sur plusieurs pistes (même règle que pour une piste). */
export function setAttrFlagMany(
  t: FileTrackEdits,
  indexes: readonly number[],
  attr: AttrFlag,
  on: boolean,
  extras: readonly StreamExtra[] | undefined,
): FileTrackEdits {
  let next = t;
  for (const i of indexes) next = setAttrFlag(next, i, attr, on, extras);
  return next;
}

/** Libellés courts des drapeaux d'attribut ACTIFS d'une piste (pour les puces et le récapitulatif). */
export function activeAttrLabels(
  edit: TrackEdit | undefined,
  extras: readonly StreamExtra[] | undefined,
  index: number,
  kind: string,
): string[] {
  return attrFlagsFor(kind)
    .filter((a) => shownAttrFlag(edit, a.field, extras, index))
    .map((a) => a.short);
}

/** Valeur affichée d'un drapeau : correction manuelle, sinon drapeau de la source, sinon « non ». */
export function shownFlag(
  edit: TrackEdit | undefined,
  field: "default" | "forced",
  source: { default?: boolean; forced?: boolean },
): boolean {
  return edit?.[field] ?? source[field] ?? false;
}


// ── Réglages audio par piste (action, codec, décalage, normalisation) ────────
// ⚠ Pendant Rust : `push_audio_track_args` dans `services/media/ffmpeg_args.rs`.

export const MAX_AUDIO_DELAY_MS = 600_000;

/** Décalage en secondes saisi → millisecondes entières, borné ; NaN → 0. */
export function secondsToDelayMs(secs: number): number {
  if (!Number.isFinite(secs)) return 0;
  const ms = Math.round(secs * 1000);
  return Math.max(-MAX_AUDIO_DELAY_MS, Math.min(MAX_AUDIO_DELAY_MS, ms));
}

/** Décalage saisi en millisecondes → entier borné (±MAX_AUDIO_DELAY_MS) ; NaN → 0. */
export function clampDelayMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  return Math.max(-MAX_AUDIO_DELAY_MS, Math.min(MAX_AUDIO_DELAY_MS, Math.round(ms)));
}

/**
 * Champ de `TrackEdit` qui porte le décalage d'une piste (audio ou sous-titre interne).
 * ⚠ Pendant Rust : `audio_delay_ms` / `sub_delay_ms` dans `services/media/ffmpeg_args.rs`
 *   (entrée supplémentaire du même fichier, précédée de `-itsoffset`).
 */
export function delayField(codecType: string): "audio_delay_ms" | "sub_delay_ms" | null {
  if (codecType === "audio") return "audio_delay_ms";
  if (codecType === "subtitle") return "sub_delay_ms";
  return null;
}

/** Décalage (ms) imposé à une piste ; 0 = aucun. */
export function trackDelayMs(edit: TrackEdit | undefined, codecType: string): number {
  const f = delayField(codecType);
  return (f && edit?.[f]) || 0;
}

/** Impose un décalage (ms) à une piste ; 0 retire la correction. Sans effet sur une piste vidéo. */
export function setTrackDelay(t: FileTrackEdits, index: number, codecType: string, ms: number): FileTrackEdits {
  const f = delayField(codecType);
  if (!f) return t;
  const v = clampDelayMs(ms);
  return patchEdit(t, index, { [f]: v === 0 ? undefined : v });
}

/** « +1500 ms » / « -250 ms » ; chaîne vide si aucun décalage. */
export function formatDelayMs(ms: number): string {
  if (!ms) return "";
  return `${ms > 0 ? "+" : ""}${ms} ms`;
}

export interface EffectiveAudio {
  action: "copy" | "reencode";
  targetCodec: AudioCodec;
  /** La normalisation impose le ré-encodage même si l'action demandée est « copier ». */
  forcedByNormalize: boolean;
}

/**
 * Règle audio EFFECTIVE d'une piste : la règle du profil, surchargée par la correction manuelle.
 * Normaliser le volume ré-encode toujours (impossible en copie). Miroir de `push_audio_track_args`.
 */
export function effectiveAudio(
  edit: TrackEdit | undefined,
  rule: { action: "copy" | "reencode"; targetCodec: AudioCodec },
): EffectiveAudio {
  const normalize = edit?.normalize === true;
  const action = normalize ? "reencode" : (edit?.audio_action ?? rule.action);
  return {
    action,
    targetCodec: edit?.audio_codec ?? rule.targetCodec,
    forcedByNormalize: normalize && (edit?.audio_action ?? rule.action) === "copy",
  };
}

/** Une piste audio porte-t-elle un réglage propre (action, codec, décalage, normalisation) ? */
export function hasAudioSettings(edit: TrackEdit | undefined): boolean {
  return (
    !!edit &&
    (edit.audio_action !== undefined ||
      edit.audio_codec !== undefined ||
      edit.audio_delay_ms !== undefined ||
      edit.normalize !== undefined)
  );
}

/** Retire tous les réglages audio d'une piste (titre, drapeaux, inclusion restent). */
export function clearAudioSettings(t: FileTrackEdits, index: number): FileTrackEdits {
  return patchEdit(t, index, {
    audio_action: undefined,
    audio_codec: undefined,
    audio_delay_ms: undefined,
    normalize: undefined,
  });
}

// ── Actions groupées (sélection multiple) ────────────────────────────────────
// Chaque fonction applique la MÊME règle que son équivalent « une piste » : la valeur qui
// retombe sur l'automatique / la source retire la correction.

/** Coche / décoche plusieurs pistes d'un MÊME type (`auto` = règle de langue de ce type). */
export function setIncludedMany(
  t: FileTrackEdits,
  indexes: readonly number[],
  on: boolean,
  auto: ReadonlySet<number>,
): FileTrackEdits {
  let next = t;
  for (const i of indexes) next = setIncluded(next, i, on, auto);
  return next;
}

/** Impose / retire le drapeau « forcé » de plusieurs pistes (retombe sur la source si identique). */
export function setForcedMany(
  t: FileTrackEdits,
  indexes: readonly number[],
  on: boolean,
  extras: readonly StreamExtra[] | undefined,
): FileTrackEdits {
  let next = t;
  for (const i of indexes) {
    const src = sourceFlags(extras, i).forced ?? false;
    next = patchEdit(next, i, { forced: on === src ? undefined : on });
  }
  return next;
}

/** Retire le drapeau « par défaut » de plusieurs pistes (« non » explicite, comme une piste seule). */
export function clearDefaultMany(t: FileTrackEdits, indexes: readonly number[]): FileTrackEdits {
  let next = t;
  for (const i of indexes) next = patchEdit(next, i, { default: false });
  return next;
}

/** Impose le même décalage (ms) à plusieurs pistes audio / sous-titres. */
export function setDelayMany(
  t: FileTrackEdits,
  targets: readonly { index: number; codec_type: string }[],
  ms: number,
): FileTrackEdits {
  let next = t;
  for (const s of targets) next = setTrackDelay(next, s.index, s.codec_type, ms);
  return next;
}

/** Index des pistes d'un type dont la langue EFFECTIVE est `lang` (ordre de la source). */
export function indexesWithLang(
  streams: readonly StreamInfo[],
  kind: TrackKind,
  lang: string,
  langOverrides: Readonly<Record<string, string>> | undefined,
): number[] {
  return streams
    .filter((s) => s.codec_type === kind)
    .filter((s) => (langOverrides?.[s.index] ?? langOverrides?.[String(s.index)] ?? s.language) === lang)
    .map((s) => s.index);
}

// ── Détails techniques (stream_extras) ───────────────────────────────────────

/** Débit bit/s → « 640 kb/s » / « 4,2 Mb/s ». `null` si inconnu. */
export function formatBitrate(bps: number | null | undefined): string | null {
  if (!bps || bps < 500) return null; // < 0,5 kb/s : s'afficherait « 0 kb/s » (sous-titres texte) → pas d'information
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1).replace(".", ",")} Mb/s`;
  return `${Math.round(bps / 1000)} kb/s`;
}

/** Fréquence d'échantillonnage Hz → « 48 kHz » / « 44,1 kHz ». */
export function formatSampleRate(hz: number | null | undefined): string | null {
  if (!hz || hz <= 0) return null;
  return `${(hz / 1000).toString().replace(".", ",")} kHz`;
}

export interface DetailLine {
  label: string;
  value: string;
}

/**
 * Lignes « Détails techniques » d'une piste, uniquement celles dont la valeur est connue
 * (une analyse ancienne n'a pas toutes les infos : on n'affiche jamais « — »).
 */
export function technicalDetails(stream: StreamInfo, extra: StreamExtra | undefined): DetailLine[] {
  const out: DetailLine[] = [{ label: "Codec", value: stream.codec_name.toUpperCase() }];
  const add = (label: string, value: string | null | undefined) => {
    if (value) out.push({ label, value });
  };
  add("Profil", extra?.profile);
  if (stream.codec_type === "video") {
    if (stream.width && stream.height) add("Résolution", `${stream.width}×${stream.height}`);
    add("Ratio", extra?.display_aspect_ratio);
    add("Profondeur", extra?.bit_depth ? `${extra.bit_depth} bits` : null);
    add("Pixel", extra?.pix_fmt);
    add("Entrelacement", extra?.field_order);
  } else if (stream.codec_type === "audio") {
    const ch = extra?.channels ?? stream.channels;
    add("Canaux", ch ? (extra?.channel_layout ? `${ch} (${extra.channel_layout})` : String(ch)) : null);
    add("Échantillonnage", formatSampleRate(extra?.sample_rate));
    add("Profondeur", extra?.bit_depth ? `${extra.bit_depth} bits` : null);
  }
  add("Débit", formatBitrate(extra?.bit_rate));
  if (extra?.default_flag !== undefined) add("Défaut (source)", extra.default_flag ? "oui" : "non");
  if (extra?.forced_flag !== undefined) add("Forcé (source)", extra.forced_flag ? "oui" : "non");
  for (const a of ATTR_FLAGS) {
    // Seuls les attributs ACTIFS dans la source sont listés : « non » partout serait du bruit.
    if ((a.kinds as readonly string[]).includes(stream.codec_type) && extra?.[a.source]) {
      add(`${a.label} (source)`, "oui");
    }
  }
  return out;
}

// ── Piste vidéo : titre et langue ─────────────────────────────────────────────
// Miroir de `video_tag_args` côté Rust (`-metadata:s:v:0 title=… / language=…`). La vidéo reste
// toujours incluse ; seuls ses tags sont corrigeables. Absent = tags de la source conservés.

/** La correction porte-t-elle un titre ou une langue de piste vidéo ? */
export function hasVideoSettings(edit: TrackEdit | undefined): boolean {
  return !!edit && (edit.title !== undefined || edit.language !== undefined);
}

/** Retire titre et langue imposés à la piste vidéo (les autres champs de la correction restent). */
export function clearVideoSettings(t: FileTrackEdits, index: number): FileTrackEdits {
  return patchEdit(t, index, { title: undefined, language: undefined });
}

/** Langue affichée de la piste vidéo : celle imposée, sinon celle de la source (`und` si vide). */
export function videoLanguage(video: Pick<StreamInfo, "language">, edit: TrackEdit | undefined): string {
  return edit?.language ?? (video.language || "und");
}

/** Impose la langue de la vidéo ; la langue de la source retire la correction. */
export function setVideoLanguage(
  t: FileTrackEdits,
  video: Pick<StreamInfo, "index" | "language">,
  lang: string,
): FileTrackEdits {
  return patchEdit(t, video.index, { language: lang === (video.language || "und") ? undefined : lang });
}

/**
 * Impose le titre de la vidéo. `autoTitle` = titre que la sortie aurait sans correction (mode des
 * titres de pistes appliqué, cf. `autoTrackTitle`) : le saisir retire la correction.
 */
export function setVideoTitle(
  t: FileTrackEdits,
  video: Pick<StreamInfo, "index">,
  title: string,
  autoTitle: string,
): FileTrackEdits {
  return patchEdit(t, video.index, { title: title === autoTitle ? undefined : title });
}
