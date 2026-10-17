// fileEdits.ts
// Ce qui a été modifié à la main sur un fichier (pistes, langues, sous-titres externes, chapitres) :
// alimente le point « modifié » près du nom dans le tableau. Pur (aucune dépendance Svelte / Tauri).

import type { AppFile, FileTrackEdits } from "../types";
import { trackEditCount } from "./trackEdits";

/** État du store lu pour un fichier (le composant le tire de `encoder`). */
export interface FileEditContext {
  /** Langues audio / sous-titres choisies pour ce fichier seulement. */
  langSelection?: boolean;
  trackEdits?: FileTrackEdits;
  /** Langues / codecs forcés par piste (audio et sous-titres). */
  streamOverrides?: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Libellés courts des modifications manuelles d'un fichier (vide = fichier non modifié). */
export function fileEditParts(
  file: Pick<AppFile, "custom_chapters" | "external_subs">,
  ctx: FileEditContext,
): string[] {
  const parts: string[] = [];
  if (ctx.langSelection) parts.push("sélection de langues");
  const tracks = trackEditCount(ctx.trackEdits);
  if (tracks > 0) parts.push(plural(tracks, "piste modifiée", "pistes modifiées"));
  if ((ctx.streamOverrides ?? 0) > 0) parts.push("langues ou codecs forcés");
  const ext = file.external_subs?.length ?? 0;
  if (ext > 0) parts.push(plural(ext, "sous-titre externe", "sous-titres externes"));
  if (file.custom_chapters != null) parts.push("chapitres édités");
  return parts;
}

/** Infobulle du point « modifié » : « Modifié à la main : 2 pistes modifiées · chapitres édités ». */
export function fileEditTitle(parts: readonly string[]): string {
  return parts.length ? `Modifié à la main : ${parts.join(" · ")}` : "";
}
