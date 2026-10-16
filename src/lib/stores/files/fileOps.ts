// fileOps.ts — petites opérations pures sur la liste de fichiers et sur les
// ensembles de sélection (chemins). Chaque fonction renvoie une nouvelle valeur.

import type { AppFile, ExternalSubtitleTrack } from "../types";

/** Copie de `set` avec `path` basculé (ajouté s'il manque, retiré sinon). */
export function toggled(set: Set<string>, path: string): Set<string> {
  const s = new Set(set);
  s.has(path) ? s.delete(path) : s.add(path);
  return s;
}

/** Copie de `set` sans `path`. */
export function without(set: Set<string>, path: string): Set<string> {
  const s = new Set(set);
  s.delete(path);
  return s;
}

/** Applique `fn` au seul fichier `path`. */
export function mapFile(files: AppFile[], path: string, fn: (f: AppFile) => AppFile): AppFile[] {
  return files.map((f) => (f.path === path ? fn(f) : f));
}

/** Déplace `fromPath` à la position de `toPath` ; liste inchangée si l'un manque ou s'ils sont égaux. */
export function reorder(files: AppFile[], fromPath: string, toPath: string): AppFile[] {
  const arr = [...files];
  const fromIdx = arr.findIndex((f) => f.path === fromPath);
  const toIdx = arr.findIndex((f) => f.path === toPath);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return files;
  const [moved] = arr.splice(fromIdx, 1);
  arr.splice(toIdx, 0, moved);
  return arr;
}

/** Modifie une piste externe (`trackPath`) d'un fichier. */
export function patchExternalSub(
  files: AppFile[],
  filePath: string,
  trackPath: string,
  patch: Partial<ExternalSubtitleTrack>,
): AppFile[] {
  return mapFile(files, filePath, (f) => ({
    ...f,
    external_subs: f.external_subs.map((s) => (s.path === trackPath ? { ...s, ...patch } : s)),
  }));
}

/** Décalage en ms : arrondi ; valeur non finie → 0. */
export function normalizeOffsetMs(offsetMs: number): number {
  return Number.isFinite(offsetMs) ? Math.round(offsetMs) : 0;
}

/** Nom de fichier (dernier segment d'un chemin Windows ou POSIX). */
export function baseName(path: string): string {
  return path.split(/[\\\/]/).pop() ?? path;
}
