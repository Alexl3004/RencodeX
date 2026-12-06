// nameTokens.ts — blocs du nom de sortie pour l'onglet Sortie de l'inspecteur (maquette L2-08) : « Titre · TMDB »,
// « S01E22 · nom », « VOSTFR · pistes », « 1080P · vidéo », « H265 · preset », « AAC · pistes », « (1) · suffixe »…
// Lecture seule et indicatif : le nom est découpé après coup (le gabarit n'est pas rejoué) ; un bloc qu'on ne sait pas
// classer est attribué au nom du fichier source. Pur → testable seul.

export type TokenOrigin = "TMDB" | "nom" | "pistes" | "vidéo" | "préréglage" | "suffixe";

export interface NameToken {
  /** Texte affiché dans la pastille (« Titre » pour le titre de l'œuvre). */
  label: string;
  origin: TokenOrigin;
  /** Texte réel du bloc (infobulle). */
  text: string;
}

const SE_RE = /^S\d{1,2}E\d{1,4}(?:-?E\d{1,4})?$/i;
const RES_RE = /^(?:\d{3,4}[pi]|4K|UHD|2160P)$/i;
const CODEC_RE = /^(?:[HX]\.?26[45]|HEVC|AVC|AV1|VP9)$/i;
const BITS_RE = /^\d{1,2}[- ]?bits?$/i;
const AUDIO_RE = /^(?:AAC|AC3|E-?AC3|DDP?(?:\d\.\d)?|DTS(?:-HD)?|FLAC|OPUS|MP3|TRUEHD|ATMOS)$/i;
const LANG_RE = /^(?:VOSTFR|VOSTA|VOST|VOSTEN|VF[FQI2]?|VFQ|VO|MULTI|MULTi|DUAL|TRUEFRENCH|FRENCH|SUBFRENCH|VQ)$/i;
const SUFFIX_RE = /^\(\d+\)$/;
const YEAR_RE = /^[([]?(?:19|20)\d{2}[)\]]?$/;

/**
 * Découpe `name` (sans extension) en blocs. `seasonEpisode` sert à repérer la fin du titre ; `titleFromTmdb` dit si le
 * titre vient de la fiche TMDB (sinon du nom du fichier).
 */
export function nameTokens(name: string, opts: { seasonEpisode?: string; titleFromTmdb: boolean; separator?: string }): NameToken[] {
  const sep = opts.separator && opts.separator !== " " ? opts.separator : " ";
  const parts = name.split(sep === " " ? /\s+/ : sep).filter(Boolean);
  if (parts.length === 0) return [];
  // Fin du titre : premier bloc reconnu (épisode, année, résolution…) ; le titre est tout ce qui précède.
  const known = (p: string) => SE_RE.test(p) || RES_RE.test(p) || CODEC_RE.test(p) || BITS_RE.test(p) || AUDIO_RE.test(p) || LANG_RE.test(p) || SUFFIX_RE.test(p) || YEAR_RE.test(p);
  let end = parts.findIndex((p) => (opts.seasonEpisode && p.toUpperCase() === opts.seasonEpisode.toUpperCase()) || known(p));
  if (end < 0) end = parts.length;
  const out: NameToken[] = [];
  if (end > 0) out.push({ label: "Titre", origin: opts.titleFromTmdb ? "TMDB" : "nom", text: parts.slice(0, end).join(sep) });
  for (const p of parts.slice(end)) {
    const origin: TokenOrigin =
      SE_RE.test(p) ? "nom"
      : YEAR_RE.test(p) ? (opts.titleFromTmdb ? "TMDB" : "nom")
      : RES_RE.test(p) ? "vidéo"
      : CODEC_RE.test(p) || BITS_RE.test(p) ? "préréglage"
      : AUDIO_RE.test(p) || LANG_RE.test(p) ? "pistes"
      : SUFFIX_RE.test(p) ? "suffixe"
      : "nom";
    out.push({ label: p, origin, text: p });
  }
  return out;
}
