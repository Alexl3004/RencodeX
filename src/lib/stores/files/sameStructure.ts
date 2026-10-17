// sameStructure.ts — « Appliquer ces corrections aux fichiers de même structure ».
// Pur (aucune dépendance Svelte / Tauri) → testable seul.
//
// Une saison d'épisodes partage presque toujours les mêmes pistes : on corrige un épisode à la main
// (pistes cochées, langues UND, ordre / titres / drapeaux, type de contenu) puis on recopie ces
// corrections sur tous les épisodes qui ont exactement la même disposition de pistes.
//
// Les corrections de pistes sont indexées par index de flux SOURCE : elles n'ont de sens que sur un
// fichier dont les pistes audio / sous-titres sont les mêmes, aux mêmes index. D'où la « signature ».

import type { AppFile, FileTrackEdits, MediaKind, StreamInfo } from "../types";
import { cloneTrackEdits, isEmptyTrackEdits } from "../encoding/trackEdits";

/** Corrections propres à UN fichier, telles qu'on peut les recopier ailleurs. Champ absent = rien à copier. */
export interface FileCorrections {
  /** Langues audio / sous-titres cochées pour ce fichier (écart avec les réglages globaux). */
  selAudio?: string[];
  selSubs?: string[];
  /** Langues assignées aux pistes « und » (index de flux → code langue). */
  audioOverrides?: Record<string, string>;
  subOverrides?: Record<string, string>;
  /** Régions forcées des pistes audio (nom de fichier uniquement). */
  regionOverrides?: Record<string, string>;
  /** Ordre, titres, drapeaux, inclusion, réglages audio par piste. */
  trackEdits?: FileTrackEdits;
  /** Type de contenu corrigé à la main (film / série / animé). */
  contentKind?: MediaKind;
  /** Animation / prise de vue réelle forcée. */
  animation?: boolean;
}

/** Vue en lecture seule des réglages par fichier (les maps / records du store). */
export interface CorrectionSources {
  fileSelAudio: ReadonlyMap<string, ReadonlySet<string>>;
  fileSelSubs: ReadonlyMap<string, ReadonlySet<string>>;
  audioOverrides: Readonly<Record<string, Readonly<Record<string, string>>>>;
  subOverrides: Readonly<Record<string, Readonly<Record<string, string>>>>;
  regionOverrides: Readonly<Record<string, Readonly<Record<string, string>>>>;
  trackEdits: Readonly<Record<string, FileTrackEdits>>;
}

const nonEmpty = (o: Readonly<Record<string, string>> | undefined): Record<string, string> | undefined =>
  o && Object.keys(o).length > 0 ? { ...o } : undefined;

// ── Structure ────────────────────────────────────────────────────────────────

/**
 * Signature de la disposition des pistes audio et sous-titres : index, type, codec et langue de chaque
 * piste, dans l'ordre des index. La vidéo, les pièces jointes et les titres n'en font pas partie
 * (ils varient d'un épisode à l'autre sans changer le sens des corrections) ; ils décalent en revanche
 * les index, déjà inclus dans la signature.
 */
export function streamSignature(streams: readonly StreamInfo[] | undefined): string {
  if (!streams?.length) return "";
  return streams
    .filter((s) => s.codec_type === "audio" || s.codec_type === "subtitle")
    .slice()
    .sort((a, b) => a.index - b.index)
    .map((s) => `${s.index}|${s.codec_type}|${(s.codec_name ?? "").toLowerCase()}|${(s.language || "und").toLowerCase()}`)
    .join(";");
}

/** Deux fichiers ont-ils la même disposition de pistes ? Un fichier sans piste audio ni sous-titre ne ressemble à rien. */
export function hasSameStructure(a: Pick<AppFile, "streams">, b: Pick<AppFile, "streams">): boolean {
  const sig = streamSignature(a.streams);
  return sig !== "" && sig === streamSignature(b.streams);
}

/**
 * Fichiers de `files` ayant la même structure que `source` (hors `source` elle-même), parmi ceux que
 * `canTarget` accepte (analysés, ni en file ni encodés…).
 */
export function findSameStructure(
  source: AppFile,
  files: readonly AppFile[],
  canTarget: (f: AppFile) => boolean,
): AppFile[] {
  const sig = streamSignature(source.streams);
  if (sig === "") return [];
  return files.filter((f) => f.path !== source.path && canTarget(f) && streamSignature(f.streams) === sig);
}

// ── Corrections ──────────────────────────────────────────────────────────────

/** Relève les corrections propres à `file` (copies : aucun objet partagé avec le store). */
export function collectCorrections(file: AppFile, src: CorrectionSources): FileCorrections {
  const out: FileCorrections = {};

  const a = src.fileSelAudio.get(file.path);
  if (a && a.size > 0) out.selAudio = [...a];
  const s = src.fileSelSubs.get(file.path);
  if (s && s.size > 0) out.selSubs = [...s];

  const ao = nonEmpty(src.audioOverrides[file.path]);
  if (ao) out.audioOverrides = ao;
  const so = nonEmpty(src.subOverrides[file.path]);
  if (so) out.subOverrides = so;
  const ro = nonEmpty(src.regionOverrides[file.path]);
  if (ro) out.regionOverrides = ro;

  const te = src.trackEdits[file.path];
  if (te && !isEmptyTrackEdits(te)) out.trackEdits = cloneTrackEdits(te);

  if (file.content_kind_override) out.contentKind = file.content_kind_override;
  if (typeof file.animation_override === "boolean") out.animation = file.animation_override;

  return out;
}

export function hasCorrections(c: FileCorrections): boolean {
  return correctionLabels(c).length > 0;
}

/** Libellés lisibles de ce qui sera recopié (infobulle du menu, journal). */
export function correctionLabels(c: FileCorrections): string[] {
  const out: string[] = [];
  if (c.selAudio || c.selSubs) out.push("Pistes audio / sous-titres choisies");
  if (c.audioOverrides || c.subOverrides) out.push("Langues assignées aux pistes indéterminées");
  if (c.regionOverrides) out.push("Régions des pistes audio");
  if (c.trackEdits) out.push("Ordre, titres, drapeaux et réglages des pistes");
  if (c.contentKind) out.push("Type de contenu");
  if (typeof c.animation === "boolean") out.push("Animation / prise de vue réelle");
  return out;
}
