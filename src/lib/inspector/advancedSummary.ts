// ─────────────────────────────────────────────────────────────────────────────
// advancedSummary.ts — résumé d'une ligne de chaque rubrique « Avancé » (accordéon de l'inspecteur), logique pure.
//
// Chaque rubrique fermée annonce ce qu'elle contient, pour qu'on n'ait pas à l'ouvrir pour savoir si elle sert.
// Seulement de l'affichage : les valeurs viennent du fichier et des réglages déjà calculés par le parent.
// ─────────────────────────────────────────────────────────────────────────────

import type { AppFile, VideoCodec, VideoMode } from "#lib/stores/types";
import { formatFps } from "./infosModel";

export interface AdvancedSummaryInput {
  /** Fichier inspecté seul ; `null` en multi-sélection. */
  file: Pick<AppFile, "streams" | "fps" | "chapters" | "custom_chapters" | "cleaned"> | null;
  /** Nombre de fichiers ciblés. */
  targetCount: number;
  profileLabel?: string;
  presetLabel?: string;
  outputDir?: string;
  videoMode?: VideoMode;
  videoCodec?: VideoCodec;
  preset?: string;
  crf?: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const join = (parts: readonly (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

function infos(f: NonNullable<AdvancedSummaryInput["file"]>): string {
  const video = f.streams.find((s) => s.codec_type === "video");
  const audio = f.streams.filter((s) => s.codec_type === "audio").length;
  const subs = f.streams.filter((s) => s.codec_type === "subtitle").length;
  const res = video?.width && video.height ? `${video.width}×${video.height}` : null;
  return join([
    video?.codec_name.toUpperCase(),
    res,
    f.fps > 0 ? formatFps(f.fps).replace(" fps", " i/s") : null,
    plural(audio, "audio", "audio"),
    plural(subs, "sous-titre", "sous-titres"),
  ]);
}

function analyse(f: NonNullable<AdvancedSummaryInput["file"]>): string {
  const c = f.cleaned;
  if (!c) return "Découpage du nom de fichier";
  const found = [c.season_episode, c.year, c.resolution, c.provider, c.source, c.hdr, c.audio_tags].filter(Boolean);
  // Les éléments reconnus d'abord : le titre, long, est déjà dans l'en-tête et serait coupé.
  return join([...found, c.title || null]) || "Aucun élément reconnu dans le nom";
}

function chapitre(f: NonNullable<AdvancedSummaryInput["file"]>): string {
  const custom = f.custom_chapters != null;
  const list = f.custom_chapters ?? f.chapters ?? [];
  if (list.length === 0) return custom ? "Tous les chapitres retirés" : "Aucun chapitre";
  return join([plural(list.length, "chapitre", "chapitres"), custom ? "modifiés" : "liste d'origine"]);
}

function commande(i: AdvancedSummaryInput): string {
  if (i.videoMode === "copy") return "Copie vidéo (sans ré-encodage)";
  const codec = i.videoCodec === "h264" ? "h264_nvenc" : "hevc_nvenc";
  return join([codec, i.preset, i.crf !== undefined ? `cq ${i.crf}` : null]);
}

/** Résumé d'une rubrique avancée ; chaîne vide quand il n'y a rien d'utile à dire. */
export function advancedSummary(tab: string, i: AdvancedSummaryInput): string {
  if (tab === "configuration") return join([i.profileLabel, i.presetLabel, i.file ? i.outputDir : null]);
  if (!i.file) return i.targetCount > 1 ? plural(i.targetCount, "fichier", "fichiers") : "";
  if (tab === "infos") return infos(i.file);
  if (tab === "analyse") return analyse(i.file);
  if (tab === "chapitre") return chapitre(i.file);
  if (tab === "commande") return commande(i);
  return "";
}
