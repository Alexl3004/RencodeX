// sessionModel.ts — sérialisation / restauration de la session (liste de fichiers et
// overrides) et instantané d'annulation. Fonctions pures : ni runes, ni localStorage,
// ni Tauri — le store fournit les valeurs brutes et applique le résultat.

import type { AppFile, FileTrackEdits } from "../types";

export const SESSION_KEY = "rencodex.session.v1";
export const SESSION_VERSION = 1;
export const SAVE_DEBOUNCE_MS = 400;
/**
 * Copie de secours de la dernière file NON VIDE, gardée quand une sauvegarde allait la remplacer par une file vide sans
 * que l'utilisateur l'ait vidée lui-même (fichiers jugés introuvables au démarrage, disque pas encore monté…). Relue au
 * démarrage suivant si la session principale est vide ; oubliée dès qu'une file non vide est enregistrée.
 */
export const SESSION_BACKUP_KEY = "rencodex.session.v1.backup";

export type BackupAction = "keep" | "save" | "drop";

/**
 * Que faire de la copie de secours au moment d'écrire une session de `nextCount` fichiers, alors que la session
 * enregistrée en compte `storedCount` ? `userEmptied` : la file a été vidée par l'utilisateur (retrait, vider la session).
 */
export function backupAction(nextCount: number, storedCount: number, userEmptied: boolean): BackupAction {
  if (nextCount > 0 || userEmptied) return "drop";
  return storedCount > 0 ? "save" : "keep";
}

/** Nombre de fichiers d'une session enregistrée (0 si absente ou illisible). */
export function savedFileCount(raw: string | null): number {
  if (!raw) return 0;
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data?.files) ? data.files.length : 0;
  } catch {
    return 0;
  }
}

export type SetMap = Map<string, Set<string>>;
export type StreamOverrides = Record<string, Record<string, string>>;

/** État complet de la liste de fichiers (valeurs brutes, sans proxy `$state`). */
export interface SessionState {
  files: AppFile[];
  audioLangs: Set<string>;
  subLangs: Set<string>;
  selAudioOverride: Set<string> | null;
  selSubsOverride: Set<string> | null;
  fileSelAudio: SetMap;
  fileSelSubs: SetMap;
  audioOverrides: StreamOverrides;
  subOverrides: StreamOverrides;
  regionOverrides: StreamOverrides;
  trackEdits: Record<string, FileTrackEdits>;
  globalCodecOverride: Record<string, string>;
  selectedForExtraction: Set<string>;
  selectedForEncoding: Set<string>;
  selectedForState: Set<string>;
}

export const mapToObj = (m: SetMap): Record<string, string[]> =>
  Object.fromEntries([...m].map(([k, v]) => [k, [...v]]));

export const objToMap = (o: Record<string, string[]> | undefined): SetMap =>
  new Map(Object.entries(o ?? {}).map(([k, v]) => [k, new Set(v)]));

export const cloneSetMap = (m: SetMap): SetMap =>
  new Map([...m].map(([k, v]) => [k, new Set(v)] as [string, Set<string>]));

/** Garde seulement les entrées dont la clé (chemin de fichier) est dans `keep`. */
export function pruneRecord<T>(o: Record<string, T>, keep: Set<string>): Record<string, T> {
  return Object.fromEntries(Object.entries(o).filter(([p]) => keep.has(p)));
}
export function pruneSetMap(m: SetMap, keep: Set<string>): SetMap {
  return new Map([...m].filter(([p]) => keep.has(p)));
}

/** Contenu persisté (JSON) : sous-ensemble de l'état, sans les sélections transitoires. */
export function serializeSession(s: Pick<SessionState,
  | "files" | "selAudioOverride" | "selSubsOverride" | "fileSelAudio" | "fileSelSubs"
  | "audioOverrides" | "subOverrides" | "regionOverrides" | "trackEdits" | "globalCodecOverride"
>) {
  return {
    v: SESSION_VERSION,
    files:               s.files,
    selAudioOverride:    s.selAudioOverride ? [...s.selAudioOverride] : null,
    selSubsOverride:     s.selSubsOverride  ? [...s.selSubsOverride]  : null,
    fileSelAudio:        mapToObj(s.fileSelAudio),
    fileSelSubs:         mapToObj(s.fileSelSubs),
    audioOverrides:      s.audioOverrides,
    subOverrides:        s.subOverrides,
    regionOverrides:     s.regionOverrides,
    trackEdits:          s.trackEdits,
    globalCodecOverride: s.globalCodecOverride,
  };
}

/** Lit le JSON sauvegardé ; null si absent, illisible, d'une autre version ou sans fichier. */
export function parseSession(raw: string | null): any | null {
  if (!raw) return null;
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (data?.v !== SESSION_VERSION || !Array.isArray(data.files) || data.files.length === 0) {
    return null;
  }
  return data;
}

/**
 * Trie les fichiers sauvegardés : ceux disparus du disque sont écartés, ceux dont
 * l'analyse n'avait pas fini sont à ré-analyser, les autres sont restaurés (statuts
 * transitoires ramenés à « ready » : l'app a été fermée, plus rien ne tourne).
 * `currentPaths` : fichiers déjà présents (pas de doublon).
 */
export function planRestore(
  saved: AppFile[],
  existing: Set<string>,
  currentPaths: Set<string>,
): { usable: AppFile[]; interrupted: AppFile[]; missing: number } {
  const present = saved.filter((f) => existing.has(f.path));
  const missing = saved.length - present.length;
  const interrupted = present.filter((f) => f.status === "analysing" || f.status === "pending");
  const usable = present
    .filter((f) => f.status !== "analysing" && f.status !== "pending")
    .filter((f) => !currentPaths.has(f.path))
    .map((f): AppFile => ({
      ...f,
      status: ["queued", "encoding", "cancelled"].includes(f.status) ? "ready" : f.status,
      sub_extract_status:
        f.sub_extract_status === "extracting" || f.sub_extract_status === "paused"
          ? "none"
          : f.sub_extract_status,
      external_subs: f.external_subs ?? [],
    }));
  return { usable, interrupted, missing };
}
