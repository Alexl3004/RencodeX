// subExtractModel.ts — noms et dossiers de sortie de l'extraction de sous-titres.
// Fonctions pures (la résolution du dossier « Téléchargements » reste dans le store).

import type { AppFile } from "../types";

const stem = (path: string) => path.split(/[\\\/]/).pop()?.replace(/\.[^.]+$/, "");

/** Dossier du fichier source (séparateur Windows, comme avant). */
export function sourceDir(path: string): string {
  return path.split(/[\\\/]/).slice(0, -1).join("\\");
}

/** Retire les séparateurs de fin d'un dossier. */
export function trimDir(dir: string): string {
  return dir.replace(/[\\\/]+$/, "");
}

/** Nom de base des sous-titres : celui de la source, ou « Titre SxxExx Source » nettoyé. */
export function subtitleBaseName(file: AppFile, naming: "source" | string): string {
  if (naming === "source") return stem(file.path) ?? "subtitles";
  return file.cleaned?.title
    ? `${file.cleaned.title} ${file.cleaned.season_episode} ${file.cleaned.source}`
        .replace(/\s+/g, " ")
        .trim()
    : stem(file.path) ?? "subtitles";
}

/**
 * Chemin de sortie d'une piste : `nom.fre.srt`, puis `nom.fre.2.srt`, `nom.fre.3.srt`… si déjà
 * pris pendant ce lot (`used` est complété ; comparaison insensible à la casse comme Windows).
 */
export function uniqueSubtitlePath(
  used: Set<string>,
  dir: string,
  base: string,
  lang: string,
  format: string,
): string {
  let out = `${dir}\\${base}.${lang}.${format}`;
  for (let n = 2; used.has(out.toLowerCase()); n++) {
    out = `${dir}\\${base}.${lang}.${n}.${format}`;
  }
  used.add(out.toLowerCase());
  return out;
}
