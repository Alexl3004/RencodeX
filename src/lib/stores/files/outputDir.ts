// outputDir.ts — dossier de sortie PROPRE à un fichier (transformations pures de la liste de fichiers).
//
// Absent / vide = le dossier de sortie global (barre d'outils). Posé depuis l'onglet « Configuration » de l'inspecteur,
// il ne change que le DOSSIER de la sortie : le nom (`output_name`) et l'extension restent ceux du fichier.

import type { AppFile } from "../types";
import { canSetFilePreset } from "./presetAssign";

/** Même règle que le préréglage : plus modifiable une fois le fichier en file, en cours ou terminé. */
export const canSetFileOutputDir = canSetFilePreset;

/** Dossier nettoyé (espaces retirés) ; `null` si vide ou absent. */
export function cleanDir(dir: string | null | undefined): string | null {
  const t = (dir ?? "").trim();
  return t === "" ? null : t;
}

/** Dossier réellement utilisé pour ce fichier : le sien s'il en a un, sinon le dossier global. */
export function effectiveOutputDir(f: Pick<AppFile, "output_dir">, globalDir: string): string {
  return cleanDir(f.output_dir) ?? globalDir;
}

/** Attribue `dir` (null / vide = dossier global) aux fichiers `paths` éligibles. */
export function assignFileOutputDir(
  files: AppFile[],
  paths: string[],
  dir: string | null,
): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  const next = cleanDir(dir);
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !canSetFileOutputDir(f)) return f;
    if (cleanDir(f.output_dir) === next) return f;
    changed++;
    const { output_dir: _o, ...rest } = f;
    return (next ? { ...rest, output_dir: next } : rest) as AppFile;
  });
  return { files: out, changed };
}
