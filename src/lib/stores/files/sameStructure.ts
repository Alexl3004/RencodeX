// sameStructure.ts — « Appliquer ces corrections aux fichiers de même structure ».
// Pur (aucune dépendance Svelte / Tauri) → testable seul.
//
// Une saison d'épisodes partage presque toujours les mêmes pistes : on corrige un épisode à la main
// (pistes cochées, langues UND, ordre / titres / drapeaux, type de contenu) puis on recopie ces
// corrections sur tous les épisodes qui ont exactement la même disposition de pistes.
//
// Les corrections de pistes sont indexées par index de flux SOURCE : elles n'ont de sens que sur un
// fichier dont les pistes audio / sous-titres sont les mêmes, aux mêmes index. D'où la « signature ».

import type { AppFile, ChapterInfo, FileTrackEdits, MediaKind, StreamInfo } from "../types";
import { isEmptyTrackEdits, stripSyncDelays } from "../encoding/trackEdits";
import { cloneChapters } from "../encoding/chapterEdits";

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
  /** Ordre, titres, drapeaux, inclusion, réglages audio par piste (hors décalages de synchro, propres à chaque fichier). */
  trackEdits?: FileTrackEdits;
  /** Type de contenu corrigé à la main (film / série / animé). */
  contentKind?: MediaKind;
  /** Animation / prise de vue réelle forcée. */
  animation?: boolean;
  /**
   * Chapitres édités à la main (`custom_chapters`). `[]` = « aucun chapitre en sortie », une correction
   * à part entière. Les timecodes dépendent de la durée du fichier : ils sont replacés à la copie
   * (voir `transferChapters`), ainsi que la durée de la source (`chaptersDuration`).
   */
  chapters?: ChapterInfo[];
  /** Durée du fichier source (s), nécessaire pour replacer les chapitres sur une durée différente. */
  chaptersDuration?: number;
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
  // Les décalages de synchro (audio / sous-titres) restent propres à chaque fichier : non copiés.
  const copied = te ? stripSyncDelays(te) : null;
  if (copied && !isEmptyTrackEdits(copied)) out.trackEdits = copied;

  if (file.content_kind_override) out.contentKind = file.content_kind_override;
  if (typeof file.animation_override === "boolean") out.animation = file.animation_override;

  if (file.custom_chapters != null) {
    out.chapters = cloneChapters(file.custom_chapters);
    out.chaptersDuration = file.duration_secs;
  }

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
  if (c.trackEdits) out.push("Ordre, titres, drapeaux et réglages des pistes (sans les décalages de synchro)");
  if (c.contentKind) out.push("Type de contenu");
  if (typeof c.animation === "boolean") out.push("Animation / prise de vue réelle");
  if (c.chapters) out.push("Chapitres (replacés selon la durée de chaque fichier)");
  return out;
}

// ── Aperçu avant application ─────────────────────────────────────────────────

/** Pourquoi un fichier de même structure est laissé de côté. */
export type BlockReason = "queued" | "encoding" | "done" | "unanalysed" | "other";

/**
 * Plan d'une application « même structure » : ce qui serait modifié, ce qui est ignoré (et pourquoi),
 * et les fichiers dont les pistes sont tout simplement différentes (ils ne sont jamais concernés).
 */
export interface SimilarPlan {
  /** Fichiers qui recevront les corrections. */
  targets: AppFile[];
  /** Fichiers de même structure mais non modifiables pour l'instant. */
  blocked: { file: AppFile; reason: BlockReason }[];
  /** Fichiers analysés dont les pistes audio / sous-titres diffèrent de la source. */
  different: AppFile[];
}

/** Libellés courts des raisons d'exclusion (« 2 ignorés : en file / terminé »). */
export const BLOCK_REASON_LABELS: Record<BlockReason, string> = {
  queued: "en file",
  encoding: "en cours d'encodage",
  done: "terminé",
  unanalysed: "non analysé",
  other: "indisponible",
};

/** Ordre d'affichage des raisons. */
const BLOCK_REASON_ORDER: readonly BlockReason[] = ["queued", "encoding", "done", "unanalysed", "other"];

function blockReason(f: Pick<AppFile, "status">): BlockReason {
  switch (f.status) {
    case "queued": return "queued";
    case "encoding": return "encoding";
    case "done": return "done";
    case "pending":
    case "analysing": return "unanalysed";
    default: return "other";
  }
}

/**
 * Classe chaque fichier (hors `source`) : cible, ignoré (même structure mais indisponible) ou de
 * structure différente. Un fichier pas encore analysé n'a pas de pistes connues : il est « ignoré »
 * plutôt que « différent », car il pourrait convenir une fois analysé.
 */
export function planSameStructure(
  source: AppFile,
  files: readonly AppFile[],
  canTarget: (f: AppFile) => boolean,
): SimilarPlan {
  const plan: SimilarPlan = { targets: [], blocked: [], different: [] };
  const sig = streamSignature(source.streams);
  if (sig === "") return plan;
  for (const f of files) {
    if (f.path === source.path) continue;
    if (f.status === "pending" || f.status === "analysing") {
      plan.blocked.push({ file: f, reason: "unanalysed" });
    } else if (streamSignature(f.streams) !== sig) {
      plan.different.push(f);
    } else if (canTarget(f)) {
      plan.targets.push(f);
    } else {
      plan.blocked.push({ file: f, reason: blockReason(f) });
    }
  }
  return plan;
}

/** Raisons présentes parmi les fichiers ignorés, avec leur effectif, dans un ordre stable. */
export function blockedCounts(plan: Pick<SimilarPlan, "blocked">): { reason: BlockReason; label: string; count: number }[] {
  return BLOCK_REASON_ORDER
    .map((reason) => ({
      reason,
      label: BLOCK_REASON_LABELS[reason],
      count: plan.blocked.filter((b) => b.reason === reason).length,
    }))
    .filter((r) => r.count > 0);
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/** « 2 ignorés : en file / terminé » — chaîne vide s'il n'y a rien d'ignoré. */
export function blockedSummary(plan: Pick<SimilarPlan, "blocked">): string {
  const n = plan.blocked.length;
  if (n === 0) return "";
  const labels = blockedCounts(plan).map((r) => r.label).join(" / ");
  return `${n} ${plural(n, "ignoré", "ignorés")} : ${labels}`;
}

/** « 11 fichiers concernés » ; « 9 fichiers sur 11 » quand une partie seulement est cochée. */
export function previewHeadline(selected: number, total: number): string {
  if (total === 0) return "Aucun fichier concerné";
  if (selected === 0) return "Aucun fichier sélectionné";
  if (selected === total) return `${selected} ${plural(selected, "fichier concerné", "fichiers concernés")}`;
  return `${selected} ${plural(selected, "fichier", "fichiers")} sur ${total}`;
}

/**
 * Catégories de corrections que l'application ÉCRASERAIT sur la cible : celles que la source recopie
 * et que la cible a déjà définies pour elle-même. Vide = rien n'est perdu.
 */
export function overwrittenCorrections(src: FileCorrections, tgt: FileCorrections): string[] {
  const both = <K extends keyof FileCorrections>(k: K) => src[k] !== undefined && tgt[k] !== undefined;
  const overlap: FileCorrections = {};
  if (both("selAudio")) overlap.selAudio = tgt.selAudio;
  if (both("selSubs")) overlap.selSubs = tgt.selSubs;
  if (both("audioOverrides")) overlap.audioOverrides = tgt.audioOverrides;
  if (both("subOverrides")) overlap.subOverrides = tgt.subOverrides;
  if (both("regionOverrides")) overlap.regionOverrides = tgt.regionOverrides;
  if (both("trackEdits")) overlap.trackEdits = tgt.trackEdits;
  if (both("contentKind")) overlap.contentKind = tgt.contentKind;
  if (both("animation")) overlap.animation = tgt.animation;
  if (both("chapters")) overlap.chapters = tgt.chapters;
  return correctionLabels(overlap);
}
