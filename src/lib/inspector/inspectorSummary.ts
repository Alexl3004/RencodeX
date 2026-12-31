// inspectorSummary.ts — résumé de l'inspecteur, logique pure.
// Des APERÇUS, pas des liens (la navigation vers les onglets passe par le rail) ; trois valeurs se modifient sur place :
// type, préréglage, nom de sortie. Compact : deux sections seulement — « Réglages » (type, origine, préréglage, nom,
// destination — bibliothèque si le tri range le fichier, sinon dossier de sortie —, vérification) puis « Pistes conservées ». Le détail des réglages d'encodage est dans Avancé › Paramètres d'encodage.
// Les valeurs viennent des fonctions déjà utilisées ailleurs (vues de pistes de l'onglet Pistes, origine de la
// détection) : ce module ne fait que l'ordre, les libellés, l'agrégation multi-sélection et les cas « — ».

import type { AppFile } from "#lib/stores/types";
import type { TrackView } from "./tracksModel";
import { formatBitrate, formatFps, videoCodecLabel } from "./infosModel";
import { containerLabel } from "#lib/fileTable/rowModel";
import { formatSize } from "#lib/utils";
import { langName } from "#lib/stores/naming";

export type SummarySectionId = "settings" | "tracks";

export interface SummaryRow {
  label: string;
  /** Valeur affichée ; « — » si inconnue. */
  value: string;
  /** Valeur absente ou secondaire : affichée en atténué. */
  muted: boolean;
  /** Valeur modifiable sur place (sélecteur ou champ) ; absent = lecture seule. */
  edit?: SummaryEdit;
  /** Dossier de destination : affiché avec l'indicateur « existe / sera créé » (comme la revue avant encodage). */
  dir?: boolean;
  /** Seconde ligne atténuée sous la valeur (ligne « Encodage » : bits, AQ, passes). */
  sub?: string;
  /** Valeur longue tenue sur UNE ligne (points de suspension, valeur entière en infobulle). */
  oneLine?: boolean;
}

/** Valeurs modifiables depuis le résumé : type de média, nom de sortie (fichier unique), préréglage. */
export type SummaryEdit = "kind" | "output" | "preset";

/** Pistes conservées d'un type, en UNE ligne (la hauteur du Résumé ne grandit pas avec le nombre de pistes) :
 *  type, langues, codecs de sortie (« ×3 » s'il y a plusieurs pistes), drapeaux réunis. Le détail est dans l'onglet Pistes. */
export interface SummaryTrack {
  /** Index de la première piste du type (clé de rendu). */
  index: number;
  /** « Audio » / « ST ». */
  kind: string;
  /** Langues distinctes, dans l'ordre de sortie : « fre », « jpn, eng ». */
  lang: string;
  /** Codecs de sortie distincts, « ×N » si plusieurs pistes : « AAC · 2.0 », « ASS ×3 ». */
  tech: string;
  /** Infobulle : une ligne par piste (langue · codec · drapeaux), puis le détail du codec si une seule piste. */
  techTitle: string;
  /** Drapeaux distincts réunis : « Forcé, Défaut, SDH ». */
  flags: string;
}

export interface SummarySection {
  id: SummarySectionId;
  title: string;
  /** Résumé discret à droite du titre (« 2 audio · 1 ST »). */
  aside?: string;
  rows: SummaryRow[];
  /** Section Pistes, fichier unique : une ligne par piste conservée. */
  tracks?: SummaryTrack[];
}

export interface SummaryInput {
  /** Type de contenu (« Série »…). */
  kind: string | null;
  /** Origine de la détection ; `null` = sans objet (avant analyse, ou déjà lisible dans le bloc d'infos) → ligne masquée. */
  detection: string | null;
  /** Fichier unique : vues de pistes de la sortie ; `null` en multi ou sans pistes connues. */
  tracks: TrackView[] | null;
  /** Multi-sélection : langues conservées par type, déjà agrégées (`langCounts`). */
  tracksAggregate?: { audio: string; subs: string } | null;
  outputName: string | null;
  /** Nom de sortie modifiable sur place (fichier unique) ; en multi, chaque fichier garde le sien. */
  outputEditable?: boolean;
  outputDir: string | null;
  /** Tri en bibliothèque : dossier où la sortie sera rangée (aperçu Rust) ; `null` = pas de rangement. */
  libraryDir?: string | null;
  /** Tri activé mais ce fichier ne sera pas rangé : raison (« Non trié : … ») ; `null` = rien à signaler. */
  libraryNote?: string | null;
  preset: string | null;
  /** Réglages d'encodage du préréglage (deux lignes) ; absent = ligne masquée (multi-sélection). */
  encode?: { line: string; sub: string } | null;
  /** État de la vérification ; `null` = aucun fichier terminé → ligne masquée. */
  verify: string | null;
  /**
   * Fichier unique TERMINÉ : chemin réel de la sortie (`null` si inconnu, ancienne session). La section devient « Sortie »,
   * en lecture seule et courte : préréglage, nom et dossier réels. Type et préréglage ne se modifient plus, et la
   * vérification est déjà dans l'en-tête du rapport.
   */
  finished?: { outputPath: string | null } | null;
}

const DASH = "—";
const row = (label: string, value: string | null | undefined, muted = false): SummaryRow => ({
  label, value: value?.trim() ? value : DASH, muted: muted || !value?.trim(),
});
const editable = (r: SummaryRow, edit: SummaryEdit): SummaryRow => ({ ...r, edit });

type FlagView = Pick<TrackView, "isDefault" | "isForced" | "isOriginal" | "isSdh" | "isAudioDescription" | "isCommentary" | "delayMs">;

/** Drapeaux lisibles d'une piste (texte atténué, pas de badges) : « Défaut, VO, +120 ms ». */
export function trackFlags(v: FlagView): string {
  const delay = v.delayMs ? `${v.delayMs > 0 ? "+" : "−"}${Math.abs(v.delayMs)} ms` : "";
  return [
    v.isDefault && "Défaut", v.isForced && "Forcé", v.isOriginal && "VO", v.isSdh && "SDH",
    v.isAudioDescription && "AD", v.isCommentary && "Commentaire", delay,
  ].filter(Boolean).join(", ");
}

const isUnknown = (lang: string) => ["", "und"].includes(lang.trim().toLowerCase());

/** Pistes conservées (audio puis sous-titres, ordre de sortie). La vidéo n'y figure pas : elle est dans les faits du fichier. */
export function summaryTracks(views: readonly TrackView[]): SummaryTrack[] {
  const out: SummaryTrack[] = [];
  const uniq = (xs: readonly string[]) => [...new Set(xs.filter(Boolean))];
  for (const kind of ["audio", "subtitle"] as const) {
    const kept = views.filter((v) => v.kind === kind && v.included);
    if (kept.length === 0) continue;
    const langOf = (v: TrackView) => [isUnknown(v.lang) ? "langue inconnue" : v.lang.trim(), v.region ? `(${v.region})` : ""].filter(Boolean).join(" ");
    const flagsOf = kept.map(trackFlags);
    const techs = uniq(kept.map((v) => v.output.text));
    out.push({
      index: kept[0].index,
      kind: kind === "audio" ? "Audio" : "ST",
      lang: uniq(kept.map(langOf)).join(", "),
      tech: `${techs.join(", ")}${kept.length > 1 ? ` ×${kept.length}` : ""}`,
      techTitle: kept.length === 1
        ? kept[0].output.title
        : kept.map((v, i) => [langOf(v), v.output.text, flagsOf[i]].filter(Boolean).join(" · ")).join("\n"),
      flags: uniq(flagsOf.flatMap((f) => f.split(", "))).join(", "),
    });
  }
  return out;
}

/** Pistes exclues : « 1 audio (ita) · 3 ST (eng, spa) » ; `""` si tout est conservé. */
export function excludedSummary(views: readonly TrackView[]): string {
  const part = (kind: "audio" | "subtitle", word: string) => {
    const ex = views.filter((v) => v.kind === kind && !v.included);
    if (ex.length === 0) return "";
    const langs = [...new Set(ex.map((v) => v.lang.trim()).filter(Boolean))];
    return `${ex.length} ${word}${langs.length ? ` (${langs.join(", ")})` : ""}`;
  };
  return [part("audio", "audio"), part("subtitle", "ST")].filter(Boolean).join(" · ");
}

/** « 2 audio · 1 ST » : pistes conservées. */
export function keptAside(views: readonly TrackView[]): string {
  const a = views.filter((v) => v.kind === "audio" && v.included).length;
  const s = views.filter((v) => v.kind === "subtitle" && v.included).length;
  return [`${a} audio`, s ? `${s} sous-titre${s > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
}

/** Langues conservées sur plusieurs fichiers : « fre ×3, eng ×2 » (nombre de fichiers qui gardent la langue), les plus fréquentes d'abord. */
export function langCounts(perFile: readonly (readonly string[])[]): string {
  const n = new Map<string, number>();
  for (const langs of perFile) for (const l of new Set(langs)) n.set(l, (n.get(l) ?? 0) + 1);
  return [...n.entries()]
    .sort((a, b) => b[1] - a[1])   // tri stable : à égalité, ordre de la première apparition
    .map(([l, c]) => { const name = isUnknown(l) ? "langue inconnue" : l; return perFile.length > 1 ? `${name} ×${c}` : name; })
    .join(", ");
}

/** Sections du résumé : « Réglages » (valeurs modifiables d'abord), puis « Pistes conservées ». */
export function summarySections(i: SummaryInput): SummarySection[] {
  const name = row("Nom de sortie", i.outputName);
  const out: SummarySection[] = i.finished ? [finishedSection(i, i.finished.outputPath)] : [{
    id: "settings",
    title: "Réglages",
    rows: [
      editable(row("Type", i.kind), "kind"),
      ...(i.detection !== null ? [row("Origine", i.detection, true)] : []),
      editable(row("Préréglage", i.preset), "preset"),
      // Maquette L2-01 : réglages d'encodage du préréglage, sur deux lignes (détail dans Avancé › Paramètres d'encodage).
      ...(i.encode ? [{ ...row("Encodage", i.encode.line), sub: i.encode.sub || undefined }] : []),
      i.outputEditable ? editable(name, "output") : name,
      // Destination réelle : la bibliothèque si le fichier y sera rangé, sinon le dossier de sortie.
      i.libraryDir ? { ...row("Bibliothèque", i.libraryDir), dir: true } : { ...row("Dossier", i.outputDir), dir: !!i.outputDir?.trim() },
      ...(!i.libraryDir && i.libraryNote ? [row("Bibliothèque", i.libraryNote, true)] : []),
      ...(i.verify !== null ? [row("Vérification", i.verify)] : []),
    ],
  }];
  if (i.tracks) {
    const kept = summaryTracks(i.tracks);
    const excluded = excludedSummary(i.tracks);
    out.push({
      id: "tracks",
      title: "Pistes conservées",
      aside: kept.length ? keptAside(i.tracks) : undefined,
      tracks: kept,
      rows: [
        ...(kept.length === 0 ? [row("Pistes", "Aucune piste audio ni sous-titre", true)] : []),
        ...(excluded ? [row("Exclues", excluded, true)] : []),
      ],
    });
  } else if (i.tracksAggregate) {
    out.push({
      id: "tracks",
      title: "Pistes conservées",
      rows: [row("Audio", i.tracksAggregate.audio || "Aucune"), row("Sous-titres", i.tracksAggregate.subs || "Aucun")],
    });
  }
  return out;
}

/** Section « Sortie » d'un fichier terminé : ce qui a été produit, où, avec quel préréglage. Lecture seule. */
function finishedSection(i: SummaryInput, outputPath: string | null): SummarySection {
  const cut = outputPath ? Math.max(outputPath.lastIndexOf("\\"), outputPath.lastIndexOf("/")) : -1;
  const fileName = cut >= 0 ? outputPath!.slice(cut + 1) : i.outputName;
  const dir = cut > 0 ? outputPath!.slice(0, cut) : (i.libraryDir ?? i.outputDir);
  return {
    id: "settings",
    title: "Sortie",
    rows: [
      row("Préréglage", i.preset),
      { ...row("Nom de sortie", fileName), oneLine: true },
      { ...row("Dossier", dir), dir: !!dir?.trim() },
    ],
  };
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

/** « 23 min 40 s », « 1 h 02 min 08 s », « 45 s ». */
export function longClock(secs: number): string {
  const t = Math.floor(secs), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const p2 = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h} h ${p2(m)} min ${p2(s)} s`;
  return m > 0 ? `${m} min ${p2(s)} s` : `${s} s`;
}

/** Adjectif féminin d'une langue pour « VO japonaise », « VO anglaise » (d'après son nom : « Japonais » → « japonaise »). */
export function voAdjective(code: string): string {
  const n = langName(code).toLowerCase();
  if (!n || n === code.toLowerCase()) return code.toUpperCase();
  if (/(ais|ois)$/.test(n)) return `${n}e`;
  if (/en$/.test(n)) return `${n}ne`;
  if (/e$/.test(n)) return n;
  return `${n}e`;
}

export function fileFacts(f: AppFile): FileFact[] {
  const video = f.streams.find((s) => s.codec_type === "video");
  const audio = f.streams.filter((s) => s.codec_type === "audio");
  const subs = f.streams.filter((s) => s.codec_type === "subtitle");
  const ext = f.external_subs?.length ?? 0;
  const chapters = (f.custom_chapters ?? f.chapters ?? []).length;
  const dv = f.dolby_vision?.profile ? `Dolby Vision ${f.dolby_vision.profile}` : "";
  const join = (parts: readonly (string | null | undefined)[]) => parts.map((x) => x?.trim() ?? "").filter(Boolean).join(" · ");
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
  // Quatre lignes (fiche sans défilement) : le fichier, l'image, les pistes, la provenance.
  // Maquette L2-01 : « 23 min 40 s · 1,35 Go · 8,18 Mb/s · MKV », « … · 23,976 i/s », « 1 audio · 1 sous-titre · 3 chapitres »
  // (les codecs audio sont dans « Pistes conservées », juste dessous).
  const facts: FileFact[] = [
    {
      label: "Fichier",
      value: join([f.duration_secs > 0 ? longClock(f.duration_secs) : "", f.size_mb > 0 ? formatSize(f.size_mb) : "", formatBitrate(f.bit_rate), containerLabel(f)]),
    },
    {
      label: "Vidéo",
      value: video
        ? join([videoCodecLabel(video.codec_name), video.width && video.height ? `${video.width}×${video.height}` : "", formatFps(f.fps).replace(/ fps$/, " i/s"), f.hdr_format ?? "", dv])
        : join([f.hdr_format ?? "", dv]),
    },
    {
      label: "Contenu",
      value: join([
        audio.length ? plural(audio.length, "audio", "audio") : "",
        subs.length + ext > 0 ? [subs.length ? plural(subs.length, "sous-titre") : "", ext ? plural(ext, "externe") : ""].filter(Boolean).join(" + ") : "",
        chapters > 0 ? plural(chapters, "chapitre") : "",
      ]),
    },
    { label: "Source", value: join([f.cleaned?.source, f.cleaned?.edition, f.cleaned?.provider]) },
  ];
  return facts.filter((x) => x.value);
}
