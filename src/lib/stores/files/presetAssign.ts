// presetAssign.ts — transformations pures de la liste de fichiers liées aux
// préréglages et au type de contenu. Chaque fonction renvoie la nouvelle liste
// et un compteur ; l'attribution automatique est injectée (`autoPresetFor`) pour
// ne dépendre d'aucun store.

import type { AppFile, MediaKind, StreamInfo } from "../types";
import type { EncodeSettings } from "../encoding/filePreset";
import { detectProfileKey, type ProfileKey } from "../encoding/contentProfiles";

export type AutoPresetFor = (streams: StreamInfo[], kind: ProfileKey | null) => string | null;

/** Un préréglage ne peut plus changer une fois le fichier en file, en cours ou terminé. */
export function canSetFilePreset(f: AppFile): boolean {
  return f.status !== "encoding" && f.status !== "queued" && f.status !== "done";
}

/** Le type ne peut plus être corrigé une fois le fichier en file / en cours / terminé, ni avant analyse. */
export function canSetContentKind(f: AppFile): boolean {
  return canSetFilePreset(f) && f.status !== "pending" && f.status !== "analysing";
}

/** Des paramètres propres au fichier demandent des pistes connues (la fenêtre ne montre que ce qui les concerne). */
export function canSetFileSettings(f: AppFile): boolean {
  return canSetContentKind(f) && f.streams.length > 0;
}

/** Retire le préréglage (et son marqueur « auto ») d'un fichier, ainsi que ses paramètres propres. */
function withoutPreset(f: AppFile): AppFile {
  const { preset_id: _p, preset_auto: _a, encode_settings: _s, ...rest } = f;
  return rest as AppFile;
}

/** Rejoue les règles automatiques sur un fichier dont le préréglage n'est pas manuel, et qui n'a pas ses propres paramètres. */
function replayAuto(
  f: AppFile,
  autoPresetFor: AutoPresetFor,
): { file: AppFile; presetChanged: boolean } {
  if (f.encode_settings || (f.preset_id && !f.preset_auto)) return { file: f, presetChanged: false };
  const newId = autoPresetFor(f.streams, detectProfileKey(f));
  if ((newId ?? null) === (f.preset_id ?? null)) return { file: f, presetChanged: false };
  const rest = withoutPreset(f);
  return {
    file: newId ? { ...rest, preset_id: newId, preset_auto: true } : rest,
    presetChanged: true,
  };
}

/** Attribue `presetId` (null = réglages globaux) aux fichiers `paths` éligibles. */
export function assignFilePreset(
  files: AppFile[],
  paths: string[],
  presetId: string | null,
): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  const next = presetId || null;
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetFilePreset(f)) return f;
    if ((f.preset_id ?? null) === next && !f.encode_settings) return f;
    changed++;
    // Choix manuel : le fichier sort du pilotage automatique (plus recalculé si son type change).
    const rest = withoutPreset(f);
    return next ? { ...rest, preset_id: next } : rest;
  });
  return { files: out, changed };
}

/**
 * Donne à chaque fichier éligible de `paths` ses propres paramètres (`settingsOf`). Le préréglage d'origine est gardé
 * (règles de pistes, retour en arrière) ; le CQ d'un ré-encodage (`crf_override`) est remplacé par celui des paramètres.
 */
export function assignFileSettings(
  files: AppFile[],
  paths: string[],
  settingsOf: (f: AppFile) => EncodeSettings,
): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetFileSettings(f)) return f;
    changed++;
    const { crf_override: _c, ...rest } = f;
    return { ...rest, encode_settings: settingsOf(f) };
  });
  return { files: out, changed };
}

/**
 * « Revenir au préréglage » : retire les paramètres propres. Un préréglage attribué par les règles est recalculé (le type
 * du fichier a pu être corrigé entre-temps).
 */
export function clearFileSettings(
  files: AppFile[],
  paths: string[],
  autoPresetFor: AutoPresetFor,
): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetFilePreset(f) || !f.encode_settings) return f;
    changed++;
    const { encode_settings: _s, ...rest } = f;
    return rest.preset_auto ? replayAuto(rest, autoPresetFor).file : rest;
  });
  return { files: out, changed };
}

/**
 * « Rendre aux règles » : les fichiers `paths` dont le préréglage a été choisi à la main repassent sous l'attribution
 * automatique (règles rejouées tout de suite ; aucune règle et pas de « Sinon » → réglages globaux).
 */
export function releaseToAuto(
  files: AppFile[],
  paths: string[],
  autoPresetFor: AutoPresetFor,
): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetFilePreset(f) || !f.preset_id || f.preset_auto) return f;
    changed++;
    return replayAuto(withoutPreset(f), autoPresetFor).file;
  });
  return { files: out, changed };
}

/**
 * Force le type de contenu de `paths` (null = détection automatique). Les règles
 * automatiques sont rejouées avec le nouveau type ; un préréglage manuel n'est jamais touché.
 */
export function assignContentKind(
  files: AppFile[],
  paths: string[],
  kind: MediaKind | null,
  autoPresetFor: AutoPresetFor,
): { files: AppFile[]; changed: number; presetChanged: number } {
  const wanted = new Set(paths);
  let changed = 0;
  let presetChanged = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetContentKind(f)) return f;
    if ((f.content_kind_override ?? null) === kind) return f;
    changed++;
    const { content_kind_override: _k, ...base } = f;
    const next: AppFile = kind ? { ...base, content_kind_override: kind } : base;
    const r = replayAuto(next, autoPresetFor);
    if (r.presetChanged) presetChanged++;
    return r.file;
  });
  return { files: out, changed, presetChanged };
}

/** Force « animation » (true) / « prise de vue réelle » (false) / auto (null) pour `paths`. */
export function assignAnimation(
  files: AppFile[],
  paths: string[],
  value: boolean | null,
  autoPresetFor: AutoPresetFor,
): { files: AppFile[]; changed: number; presetChanged: number } {
  const wanted = new Set(paths);
  let changed = 0;
  let presetChanged = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetContentKind(f)) return f;
    if ((f.animation_override ?? null) === value) return f;
    changed++;
    const { animation_override: _o, ...base } = f;
    const next: AppFile = value === null ? base : { ...base, animation_override: value };
    const r = replayAuto(next, autoPresetFor);
    if (r.presetChanged) presetChanged++;
    return r.file;
  });
  return { files: out, changed, presetChanged };
}

/** Options de `reapplyAuto` (toutes facultatives : sans elles, comportement historique). */
export interface ReapplyOptions {
  /**
   * Nom de sortie calculé d'un fichier (réglages courants). Fourni → quand le préréglage d'un fichier change,
   * son nom est recalculé (il en dépend : codec vidéo / audio), SAUF s'il a été édité à la main
   * (`output_name_edited`) ou si le fichier n'a pas de `cleaned`.
   */
  nameFor?: (f: AppFile) => string;
  /** Limite le rejeu à ces chemins (ex. fichiers qui viennent de recevoir un verdict distant). */
  only?: ReadonlySet<string>;
}

/**
 * Rejoue l'attribution automatique sur tous les fichiers éligibles (jamais un fichier en file / en cours /
 * terminé, jamais un préréglage manuel). Retourne aussi les chemins dont le préréglage ou le nom a changé.
 */
export function reapplyAuto(
  files: AppFile[],
  autoPresetFor: AutoPresetFor,
  opts: ReapplyOptions = {},
): { files: AppFile[]; changed: number; namesChanged: number; changedPaths: string[] } {
  let changed = 0;
  let namesChanged = 0;
  const changedPaths: string[] = [];
  const out = files.map((f) => {
    if (opts.only && !opts.only.has(f.path)) return f;
    if (!canSetContentKind(f) || !f.streams?.length) return f;
    const r = replayAuto(f, autoPresetFor);
    if (!r.presetChanged) return r.file;
    changed++;
    changedPaths.push(f.path);
    if (!opts.nameFor || !r.file.cleaned || r.file.output_name_edited === true) return r.file;
    const name = opts.nameFor(r.file);
    if (name === r.file.output_name) return r.file;
    namesChanged++;
    return { ...r.file, output_name: name };
  });
  return { files: out, changed, namesChanged, changedPaths };
}

/** Retire un préréglage supprimé de tous les fichiers qui l'utilisaient. */
/** Fichiers qui utilisent `presetId` (et si l'attribution était automatique), pour pouvoir annuler sa suppression. */
export interface PresetRef { path: string; auto: boolean }
export function presetRefsOf(files: AppFile[], presetId: string): PresetRef[] {
  return files.filter((f) => f.preset_id === presetId).map((f) => ({ path: f.path, auto: !!f.preset_auto }));
}

/**
 * Annulation de dropPresetRefs : redonne `presetId` aux fichiers `refs` encore présents et toujours sans préréglage
 * (un fichier réattribué entre-temps garde son nouveau choix).
 */
export function restorePresetRefs(
  files: AppFile[],
  presetId: string,
  refs: PresetRef[],
): { files: AppFile[]; changed: number } {
  const byPath = new Map(refs.map((r) => [r.path, r.auto]));
  let changed = 0;
  const out = files.map((f) => {
    const auto = byPath.get(f.path);
    if (auto === undefined || f.preset_id) return f;
    changed++;
    return auto ? { ...f, preset_id: presetId, preset_auto: true } : { ...f, preset_id: presetId };
  });
  return { files: out, changed };
}

export function dropPresetRefs(
  files: AppFile[],
  presetId: string,
): { files: AppFile[]; changed: number } {
  let changed = 0;
  const out = files.map((f) => {
    if (f.preset_id !== presetId) return f;
    changed++;
    return withoutPreset(f);
  });
  return { files: out, changed };
}
