// trackLinesModel.ts — textes de la liste des pistes d'UN fichier (onglet Pistes), logique pure.
//
// Tout doit se comprendre au premier regard : une phrase dit ce que le fichier final contiendra, une ligne dit la langue et le
// format en toutes lettres, un titre qui ne ferait que les répéter n'est pas affiché.

import { langName } from "#lib/stores/naming";
import type { ExternalSubRow } from "./externalSubsModel";
import { audioCodecName, subtitleCodecName } from "./infosModel";
import { FLAG_ORDER, flagDef, flagValue, isExcluded, langCode, langLabelWithRegion, type PisteCardMode, type TrackFlag } from "./pisteCardModel";
import { videoCodecName } from "./summaryText";
import type { TrackDelta } from "./trackDelta";
import type { TrackView } from "./tracksModel";

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n > 1 ? many : one}`;

// ── Résumé ───────────────────────────────────────────────────────────────────

export interface TracksHead {
  /** « 3 pistes audio, 2 sous-titres ». */
  title: string;
  /** « 4 pistes retirées du fichier final ». */
  note: string;
}

/** Ce que contient le fichier : sa sortie, ou sa source en mode « avant ». `external` : nombre de sous-titres ajoutés. */
export function tracksHead(tracks: readonly TrackView[], external: number, mode: PisteCardMode): TracksHead {
  const source = mode === "before";
  const listed = tracks.filter((t) => t.kind !== "video");
  const kept = source ? listed : listed.filter((t) => !isExcluded(t));
  const audio = kept.filter((t) => t.kind === "audio").length;
  const subs = kept.length - audio + (source ? 0 : external);
  const removed = listed.length - kept.length;
  return {
    title: `${audio ? plural(audio, "piste audio", "pistes audio") : "Aucune piste audio"}, ${subs ? plural(subs, "sous-titre") : "aucun sous-titre"}`,
    note: source ? "Contenu du fichier source" : removed ? `${plural(removed, "piste retirée", "pistes retirées")} du fichier final` : "Rien n'est retiré du fichier final",
  };
}

/** Pourquoi toutes les pistes d'un type sont gardées : aucune ne correspond aux langues demandées. */
export function unmatchedText(kind: "audio" | "subtitle", langs: ReadonlySet<string>): string {
  const what = kind === "audio" ? "piste audio" : "sous-titre";
  const none = kind === "audio" ? "Aucune" : "Aucun";
  return langs.size > 0
    ? `${none} ${what} en ${[...langs].map((l) => langName(l).toLowerCase()).join(", ")} : tout est gardé.`
    : `Aucune langue choisie pour ${kind === "audio" ? "l'audio" : "les sous-titres"} : tout est gardé.`;
}

// ── Une ligne ────────────────────────────────────────────────────────────────

/** « Français (France) », « Langue inconnue ». */
export const lineLang = (t: Pick<TrackView, "lang" | "langLabel" | "region">): string =>
  langLabelWithRegion(langCode(t.lang) === "und" ? "Langue inconnue" : t.langLabel, t.region);

/** Nom courant d'un codec, quel que soit le type de piste (« SUBRIP » → « SRT », « AC-3 » → « AC3 »). */
export function codecName(kind: TrackView["kind"], codec: string): string {
  if (kind === "video") return videoCodecName(codec);
  return kind === "audio" ? audioCodecName(codec.replace(/^(e?)-?ac-3$/i, "$1ac3")) : subtitleCodecName(codec);
}

export interface LineFormat {
  /** « AAC 2.0 ». */
  text: string;
  /** « depuis FLAC » si la piste est convertie ; "" sinon. */
  from: string;
}

/** Format d'une piste. `resolution` : vidéo seulement. Une piste retirée n'est pas convertie : son format d'origine. */
export function lineFormat(t: TrackView, mode: PisteCardMode, resolution = ""): LineFormat {
  const [out, ...rest] = t.output.text.split(" · ");
  const changed = mode !== "before" && t.output.changed && !isExcluded(t);
  return {
    text: [codecName(t.kind, changed ? out : t.codec), t.kind === "video" ? (resolution === "—" ? "" : resolution) : rest.join(" ")].filter(Boolean).join(" "),
    from: changed ? `depuis ${codecName(t.kind, t.codec)}` : "",
  };
}

/** Rôles à écrire à côté de la langue ; `main` = la piste que le lecteur choisira. */
export function lineRoles(t: TrackView): { flag: TrackFlag; label: string; main: boolean }[] {
  if (t.kind === "video") return [];
  // « Par défaut » sur une piste retirée n'aurait aucun effet : ne rien annoncer.
  return FLAG_ORDER.filter((f) => flagValue(t, f) && !(f === "default" && isExcluded(t))).map((flag) => ({ flag, label: roleLabel(t.kind, flag), main: flag === "default" }));
}

/** Libellé d'un drapeau : « Forcés » pour des sous-titres, sinon celui du modèle. */
export const roleLabel = (kind: TrackView["kind"], flag: TrackFlag): string =>
  flag === "forced" && kind === "subtitle" ? "Forcés" : flagDef(flag).label;

const words = (s: string): string[] => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Mots qui ne disent rien de plus que la ligne : type de piste, format, canaux. */
const NOISE = new Set(words(
  "audio piste track sous titre titres subtitle subtitles sub subs stereo mono surround dolby digital plus atmos lpcm pcm aac ac 3 ac3 e eac3 dd ddp dts hd ma es flac truehd opus vorbis mp3 mp2 alac " +
  "srt subrip ass ssa pgs sup vobsub webvtt vtt h 264 265 x264 x265 h264 h265 hevc avc 1 0 2 5 6 7",
));
const FORCED = new Set(["force", "forces", "forced"]);
const REGIONAL = new Set(["vf", "vff", "vfq", "vfb", "vfi", "truefrench"]);
/** Codes courts courants dans les titres, absents des noms de langue. */
const SHORT: Readonly<Record<string, readonly string[]>> = { jpn: ["jp"], fre: ["vf"], fra: ["vf"] };

const nameCache = new Map<string, ReadonlySet<string>>();
/** Façons d'écrire une langue : code, nom français, anglais et natif (« jpn », « japonais », « japanese », « 日本語 »). */
function langWords(code: string): ReadonlySet<string> {
  const hit = nameCache.get(code);
  if (hit) return hit;
  const out = new Set<string>([code, ...words(langName(code)), ...(SHORT[code] ?? [])]);
  try {
    const short = Intl.getCanonicalLocales(code)[0];
    out.add(short);
    for (const locale of ["fr", "en", short]) for (const w of words(new Intl.DisplayNames([locale], { type: "language" }).of(short) ?? "")) out.add(w);
  } catch {
    // Code que le navigateur ne connaît pas : le nom français suffit.
  }
  nameCache.set(code, out);
  return out;
}

/** Titre à afficher sous la langue : "" s'il ne fait que répéter la langue, le format ou un rôle déjà écrits. */
export function lineTitle(t: TrackView): string {
  const title = t.title.trim();
  if (!title || t.titleEdited) return title;
  const lang = langWords(langCode(t.lang));
  const region = t.region ? new Set([t.region.toLowerCase(), ...words(lineLang(t))]) : null;
  const said = (w: string) => NOISE.has(w) || lang.has(w) || (t.isForced && FORCED.has(w)) || (!!region && (REGIONAL.has(w) || region.has(w)));
  return words(title).every(said) ? "" : title;
}

/** Sous-titre ajouté depuis un fichier : son titre, sinon le nom du fichier ; décalage en clair. */
export const externalNote = (r: Pick<ExternalSubRow, "title" | "fileName" | "offset">): string =>
  [r.title || r.fileName, r.offset ? `décalé de ${r.offset}` : ""].filter(Boolean).join(", ");

// ── Différences avec la source ───────────────────────────────────────────────

const quoted = (v: unknown): string => (typeof v === "string" && v.trim() ? `« ${v.trim()} »` : "sans titre");

/** Une phrase par écart. Le format n'y est pas (« depuis FLAC » est sur la ligne), ni « retirée » (déjà à côté de la langue). */
export function changeLines(kind: TrackView["kind"], delta: readonly TrackDelta[]): string[] {
  return delta.flatMap((d) => {
    if (d.field === "lang") return [`Langue : ${langName(langCode(String(d.from)))} → ${langName(langCode(String(d.to)))}`];
    if (d.field === "title") return [`Titre : ${quoted(d.from)} → ${quoted(d.to)}`];
    const flag = FLAG_ORDER.find((f) => f === d.field);
    return flag ? [`${roleLabel(kind, flag)} : ${d.to ? "ajouté" : "retiré"}`] : [];
  });
}
