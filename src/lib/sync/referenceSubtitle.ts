// referenceSubtitle.ts — sous-titre de RÉFÉRENCE affiché pendant le calage d'une piste audio (repère de la parole).
//
// Lecture seule : sous-titre interne extrait en SRT par la commande existante (`extract_embedded_subtitle`, cache
// disque), ou sous-titre externe lu tel quel. Son décalage déjà enregistré est appliqué, pour le voir tel qu'il sortira.

import { invoke } from "@tauri-apps/api/core";
import { decodeSubtitleBytes } from "#lib/stores/files/externalSub";
import { parseAss, parseSrt, retimeTrack, type SubtitleTrack } from "#lib/subtitles/subtitleModel";

export type ReferenceSource =
  | { kind: "internal"; videoPath: string; subRank: number; offsetMs: number }
  | { kind: "external"; path: string; offsetMs: number };

export async function loadReferenceSubtitle(src: ReferenceSource): Promise<SubtitleTrack> {
  const path = src.kind === "external"
    ? src.path
    : await invoke<string>("extract_embedded_subtitle", { sourcePath: src.videoPath, subRank: src.subRank });
  const { readFile } = await import("@tauri-apps/plugin-fs");
  const { text } = decodeSubtitleBytes(await readFile(path));
  const track = /\.(ass|ssa)$/i.test(path) ? parseAss(text) : parseSrt(text);
  if (track.cues.length === 0) throw new Error("Aucune réplique lisible (sous-titre image ?).");
  return src.offsetMs ? retimeTrack(track, { offsetMs: src.offsetMs }) : track;
}
