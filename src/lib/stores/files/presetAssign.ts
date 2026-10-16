// presetAssign.ts — transformations pures de la liste de fichiers liées aux
// préréglages et au type de contenu. Chaque fonction renvoie la nouvelle liste
// et un compteur ; l'attribution automatique est injectée (`autoPresetFor`) pour
// ne dépendre d'aucun store.

import type { AppFile, MediaKind, StreamInfo } from "../types";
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

/** Retire le préréglage (et son marqueur « auto ») d'un fichier. */
function withoutPreset(f: AppFile): AppFile {
  const { preset_id: _p, preset_auto: _a, ...rest } = f;
  return rest as AppFile;
}

/** Rejoue les règles automatiques sur un fichier dont le préréglage n'est pas manuel. */
function replayAuto(
  f: AppFile,
  autoPresetFor: AutoPresetFor,
): { file: AppFile; presetChanged: boolean } {
  if (f.preset_id && !f.preset_auto) return { file: f, presetChanged: false };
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
    if ((f.preset_id ?? null) === next) return f;
    changed++;
    // Choix manuel : le fichier sort du pilotage automatique (plus recalculé si son type change).
    const rest = withoutPreset(f);
    return next ? { ...rest, preset_id: next } : rest;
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

/** Rejoue l'attribution automatique sur tous les fichiers éligibles. */
export function reapplyAuto(
  files: AppFile[],
  autoPresetFor: AutoPresetFor,
): { files: AppFile[]; changed: number } {
  let changed = 0;
  const out = files.map((f) => {
    if (!canSetContentKind(f) || !f.streams?.length) return f;
    const r = replayAuto(f, autoPresetFor);
    if (r.presetChanged) changed++;
    return r.file;
  });
  return { files: out, changed };
}

/** Retire un préréglage supprimé de tous les fichiers qui l'utilisaient. */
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
