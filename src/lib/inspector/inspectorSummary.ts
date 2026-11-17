// inspectorSummary.ts — fiche résumée de l'inspecteur « Résumé + détail » (direction Studio), logique pure.
// Une propriété par ligne (libellé, valeur courte) ; un clic ouvre le DÉTAIL, c'est-à-dire un onglet existant de
// l'inspecteur. Les valeurs sont calculées par l'appelant à partir des fonctions déjà utilisées par la file (langues
// conservées, ligne technique, vérification) : ce module ne fait que l'ordre, les libellés et les cas « — ».

import type { InspectorTab } from "./inspectorModel";
import type { AppFile } from "#lib/stores/types";
import { formatBitrate, formatFps, videoCodecLabel } from "./infosModel";
import { audioCodecLabel, containerLabel } from "#lib/fileTable/rowModel";
import { formatSize } from "#lib/utils";
import { formatDuration } from "#lib/stores/naming";

export type SummaryRowId = "kind" | "detection" | "tracks" | "output" | "preset" | "verify" | "advanced";

export interface SummaryRow {
  id: SummaryRowId;
  label: string;
  /** Valeur affichée ; « — » si inconnue. */
  value: string;
  /** Valeur absente : affichée en atténué. */
  muted: boolean;
  /** Onglet ouvert au clic ; `null` = pas de détail (le préréglage se choisit dans la ligne). */
  tab: InspectorTab | null;
}

export interface SummaryInput {
  /** Type de contenu (« Série », « Film d'animation »…), `null` si inconnu. */
  kind: string | null;
  /** État de la détection (« TMDB · fiche exacte », « Corrigé à la main »…) ; `null` = sans objet (avant analyse) → ligne masquée. */
  detection: string | null;
  /** Langues conservées, déjà composées (voir `tracksValue`). */
  tracks: string | null;
  output: string | null;
  /** État de la vérification ; `null` = sans objet (aucun fichier terminé) → ligne masquée. */
  verify: string | null;
}

const DASH = "—";
const row = (id: SummaryRowId, label: string, value: string | null, tab: InspectorTab | null): SummaryRow => ({
  id, label, value: value?.trim() ? value : DASH, muted: !value?.trim(), tab,
});

/** Lignes de la fiche : type, détection, pistes, sortie, préréglage, vérification, avancé. */
export function summaryRows(i: SummaryInput): SummaryRow[] {
  // Type : choisi dans sa ligne (sélecteur), comme le préréglage ; pas de détail.
  const rows = [row("kind", "Type", i.kind, null)];
  if (i.detection !== null) rows.push(row("detection", "Détection", i.detection, "detection"));
  rows.push(
    row("tracks", "Pistes", i.tracks, "pistes"),
    row("output", "Nom de sortie", i.output, "apercu"),
    row("preset", "Préréglage", null, null),
  );
  if (i.verify !== null) rows.push(row("verify", "Vérification", i.verify, "verification"));
  rows.push({ id: "advanced", label: "Avancé", value: "Infos · Analyse · Chapitres · Commande · Configuration", muted: true, tab: "infos" });
  return rows;
}

/** Pistes conservées en une valeur : « eng, fre · ST fre » ; « » si aucune piste connue. */
export function tracksValue(audio: string, subs: string): string {
  return [audio, subs ? `ST ${subs}` : ""].filter(Boolean).join(" · ");
}

// ── Bloc d'infos compact (entre l'aperçu et la fiche) ───────────────────────

export interface InfoBlock {
  /** Titre de l'œuvre : celui de TMDB s'il est connu, sinon le titre nettoyé du nom, sinon le nom de sortie. */
  title: string;
  /** « 2008 · S02E04 » : année et épisode connus. */
  sub: string;
  /** Infos générales : « MKV · H.264 1080p · 47m 06s · 2,3 Go · E-AC3 ». */
  general: string;
  /** Infos TMDB, `null` sans verdict : « Série · VO EN · US · fiche exacte ». */
  tmdb: string | null;
  /** Nom de sortie (avec extension), `""` si inconnu. */
  output: string;
}

export interface InfoBlockInput {
  remote: { title: string; year: number | null; media_type: "movie" | "tv" | null; original_language: string | null; origin_country: string[]; confidence: string } | null;
  cleanedTitle: string;
  cleanedYear: string;
  seasonEpisode: string;
  outputName: string;
  /** Nom de sortie complet affiché dans le bloc (avec extension). */
  outputFile?: string;
  /** Ligne technique déjà composée (ligne de la file) et morceaux additionnels (taille, audio). */
  general: string[];
}

const CONFIDENCE_LABEL: Record<string, string> = { exact: "fiche exacte", close: "fiche proche", ambiguous: "fiche ambiguë" };

export function infoBlock(i: InfoBlockInput): InfoBlock {
  const r = i.remote;
  const title = r?.title?.trim() || i.cleanedTitle.trim() || i.outputName;
  const year = r?.year ? String(r.year) : i.cleanedYear.trim();
  const tmdb = r
    ? [
        r.media_type === "tv" ? "Série" : r.media_type === "movie" ? "Film" : "",
        r.original_language ? `VO ${r.original_language.toUpperCase()}` : "",
        r.origin_country.length > 0 ? r.origin_country.join(", ") : "",
        CONFIDENCE_LABEL[r.confidence] ?? "",
      ].filter(Boolean).join(" · ")
    : null;
  return {
    title,
    sub: [year, i.seasonEpisode.trim()].filter(Boolean).join(" · "),
    general: i.general.filter(Boolean).join(" · "),
    tmdb: tmdb || null,
    output: i.outputFile?.trim() ?? "",
  };
}

// ── Faits du fichier (bloc d'infos, grille libellé / valeur) ────────────────
// Tout ce que l'app connaît d'un fichier, en valeurs courtes ; une valeur inconnue est OMISE (pas de « — »).

export interface FileFact {
  label: string;
  value: string;
}

const CHANNELS: Record<number, string> = { 1: "mono", 2: "stéréo", 6: "5.1", 8: "7.1" };

export function fileFacts(f: AppFile): FileFact[] {
  const video = f.streams.find((s) => s.codec_type === "video");
  const audio = f.streams.filter((s) => s.codec_type === "audio");
  const subs = f.streams.filter((s) => s.codec_type === "subtitle");
  const ext = f.external_subs?.length ?? 0;
  const chapters = (f.custom_chapters ?? f.chapters ?? []).length;
  const dv = f.dolby_vision?.profile ? `Dolby Vision ${f.dolby_vision.profile}` : "";
  const audioCodecs = [...new Set(audio.map((s) => {
    const c = audioCodecLabel({ streams: [s] }) || s.codec_name.toUpperCase();
    const ch = s.channels ? CHANNELS[s.channels] ?? `${s.channels} can.` : "";
    return [c, ch].filter(Boolean).join(" ");
  }))];
  const join = (parts: readonly (string | null | undefined)[]) => parts.map((x) => x?.trim() ?? "").filter(Boolean).join(" · ");
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
  // Quatre lignes (fiche sans défilement) : le fichier, l'image, les pistes, la provenance.
  const facts: FileFact[] = [
    {
      label: "Fichier",
      value: join([f.duration_secs > 0 ? formatDuration(f.duration_secs) : "", f.size_mb > 0 ? formatSize(f.size_mb) : "", formatBitrate(f.bit_rate), containerLabel(f)]),
    },
    {
      label: "Vidéo",
      value: video
        ? join([videoCodecLabel(video.codec_name), video.width && video.height ? `${video.width}×${video.height}` : "", formatFps(f.fps), f.hdr_format ?? "", dv])
        : join([f.hdr_format ?? "", dv]),
    },
    {
      label: "Contenu",
      value: join([
        audio.length ? `${plural(audio.length, "audio", "audio")} ${audioCodecs.join(", ")}` : "",
        subs.length + ext > 0 ? [subs.length ? plural(subs.length, "sous-titre") : "", ext ? plural(ext, "externe") : ""].filter(Boolean).join(" + ") : "",
        chapters > 0 ? plural(chapters, "chapitre") : "",
      ]),
    },
    { label: "Source", value: join([f.cleaned?.source, f.cleaned?.edition, f.cleaned?.provider]) },
  ];
  return facts.filter((x) => x.value);
}
