import { ALL_LANGS } from "./encoding/allLangs";
import type { CleanedName, NamingOptions, SeasonEpisodeFormat, EpisodeOnlyFormat, StreamInfo, AppFile, VideoMode, VideoCodec, TagId, AudioCodecRules, MediaKind, NamingTemplate, LangEntry, LangTagMapping } from "./types";
import { computeLangTag, extractLangTag, DEFAULT_LANG_TAG_MAPPING } from "./files/langTags";
import { resolveDetection } from "./files/resolveDetection";
import { applyTmdbToCleaned, tmdbIdTag, withTmdbYear } from "./tmdbNaming";
import { formatSize } from "../utils";
import { CHANNELS } from "./encoding/trackTitles";

// ─── Constantes ───────────────────────────────────────────────────────────────

export const SEASON_EPISODE_FORMATS: {
  value: SeasonEpisodeFormat;
  label: string;
  example: string;
}[] = [
  { value: "S01E01", label: "S01E01", example: "S01E01" },
  { value: "S1E01",  label: "S1E01",  example: "S1E01"  },
  { value: "S1 E01", label: "S1 E01", example: "S1 E01" },
  { value: "1x01",   label: "1x01",   example: "1x01"   },
];

/**
 * Formats disponibles pour les épisodes SANS saison détectée
 * (ex : "One Piece EP1180 …"). Indépendant de `SEASON_EPISODE_FORMATS` :
 * n'affecte jamais un fichier dont une saison a été reconnue.
 */
export const EPISODE_ONLY_FORMATS: {
  value: EpisodeOnlyFormat;
  label: string;
  example: string;
}[] = [
  { value: "EP1180",  label: "EP1180",  example: "EP1180"  },
  { value: "EP 1180", label: "EP 1180", example: "EP 1180" },
  { value: "EP.1180", label: "EP.1180", example: "EP.1180" },
  { value: "EP-1180", label: "EP-1180", example: "EP-1180" },
];

export const DEFAULT_TAG_ORDER: TagId[] = [
  "title",
  "year",
  "tmdbid",
  "se",
  "edition",
  "audio",
  "resolution",
  "provider",
  "source",
  "hdr", 
  "codec",
  "bitdepth",
  "audioCodec",
  "team",
  "japver",
];

/**
 * Templates par défaut : reproduisent l'ordre de DEFAULT_TAG_ORDER.
 * `{year}` applique déjà le réglage « Année » (parenthèses ou non) : ne pas
 * écrire "({year})" à la main, sauf pour forcer des parenthèses.
 */
export const DEFAULT_TEMPLATES: NamingTemplate = {
  movie:  "{title} {year} {edition} {audio} {resolution} {provider} {source} {hdr} {codec} {bitdepth} {audioCodec} {team} {japver}",
  series: "{title} {year} {se} {edition} {audio} {resolution} {provider} {source} {hdr} {codec} {bitdepth} {audioCodec} {team} {japver}",
  anime:  "{title} {se} {audio} {resolution} {provider} {source} {hdr} {codec} {bitdepth} {audioCodec} {team} {japver}",
};

/**
 * Migration de l'ancien mode « Ordre des tags » : un gabarit par type reproduisant exactement l'ancien nom
 * (tags dans l'ordre, sans les désactivés ; l'ID TMDB seulement s'il était ajouté au nom). L'ancien mode ne
 * distinguait pas les types : séries et animes gardent le même gabarit, les films le même sans `{se}`
 * (le S/E d'un film est vide de toute façon).
 */
export function templatesFromTagOrder(
  tagOrder: readonly TagId[],
  disabledTags: ReadonlySet<TagId> = new Set(),
  tmdbIdInName = false,
): NamingTemplate {
  const ids = tagOrder.filter((id) => !disabledTags.has(id) && (id !== "tmdbid" || tmdbIdInName));
  const join = (list: readonly TagId[]) => list.map((id) => `{${id}}`).join(" ") || "{title}";
  const series = join(ids);
  return {
    movie: join(ids.filter((id) => id !== "se")),
    series,
    anime: series,
  };
}

const varRe = (id: string) => new RegExp(`\\{${id}(?::[^{}]*)?\\}`);

/** Le gabarit contient-il la variable `id` (avec ou sans modificateur) ? */
export function templateHasVar(template: string, id: string): boolean {
  return varRe(id).test(template);
}

/**
 * Ajoute ou retire `{tmdbid}` d'un gabarit (interrupteur « ID TMDB dans le nom ») : ajouté juste après l'année,
 * sinon après le titre, sinon en tête ; retiré partout. Gabarit inchangé s'il est déjà dans l'état voulu.
 */
export function withTmdbIdVar(template: string, on: boolean): string {
  if (!on) return template.replace(new RegExp(varRe("tmdbid").source, "g"), "").replace(/\s{2,}/g, " ").trim();
  if (templateHasVar(template, "tmdbid")) return template;
  for (const after of ["year", "title"]) {
    const m = template.match(varRe(after));
    if (m && m.index !== undefined) {
      const at = m.index + m[0].length;
      return `${template.slice(0, at)} {tmdbid}${template.slice(at)}`;
    }
  }
  return `{tmdbid} ${template}`.trim();
}

export const MEDIA_KIND_LABELS: Record<MediaKind, string> = {
  movie:  "Film",
  series: "Série",
  anime:  "Anime",
};

export const TAG_LABELS: Record<TagId, string> = {
  title:      "Titre",
  year:       "Année",
  tmdbid:     "ID TMDB ({tmdb-129})",
  se:         "Saison/Épisode",
  edition:    "Édition (Director's Cut, IMAX…)",
  audio:      "Langue (VF, VFQ, VOSTFR…)",
  resolution: "Résolution",
  provider:   "Plateforme (NF, AMZN…)",
  source:     "Source (BluRay, WEB-DL…)",
  hdr:        "HDR (HDR10, HLG, DV…)",
  codec:      "Codec vidéo (H265)",
  bitdepth:   "Profondeur (10bit)",
  audioCodec: "Codec audio (AAC…)",
  team:       "Team",
  japver:     "(Japanese ver.)",
};

export const LANG_NAMES: Record<string, string> = {
  fre: "Français",
  eng: "Anglais",
  jpn: "Japonais",
  ger: "Allemand",
  spa: "Espagnol",
  kor: "Coréen",
  ita: "Italien",
  por: "Portugais",
  rus: "Russe",
  chi: "Chinois",
  und: "Langue inconnue",
};

/** Ordre par défaut — peut être remplacé par `prefs.langOrder`. */
export const LANG_ORDER = [
  "fre", "eng", "jpn", "kor", "ger", "spa", "ita", "por", "rus", "chi", "und",
];

/**
 * Trie un tableau de codes de langue selon un ordre de priorité configurable.
 * Les langues absentes de `order` sont placées à la fin, triées alphabétiquement.
 */
export function sortedLangs(langs: string[], order: string[] = LANG_ORDER): string[] {
  return [...langs].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
}

const COPY_BY_DEFAULT = ["aac", "opus", "ac3", "eac3", "mp3", "flac"];

const SE_RANGE_RE = /^S(\d{2,})E(\d{2,})(?:-E(\d{2,}))?$/;

// ─── Helpers internes ─────────────────────────────────────────────────────────

function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

/** Durée exacte (« 3 s », « 1 min 05 s », « 1 h 02 min 05 s ») : même arrondi et même écriture que les bilans (`durText`). */
export function formatDuration(secs: number): string {
  if (!secs || secs <= 0) return "";
  const t = Math.round(secs);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) return `${h} h ${pad2(m)} min ${pad2(s)} s`;
  if (m > 0) return `${m} min ${pad2(s)} s`;
  return `${s} s`;
}

/** Taille sans décimale sous 1 Go (« 709 Mo », « 2,03 Go ») : même formateur que `formatSize`. */
export function formatMb(mb: number): string {
  return formatSize(mb, 0);
}

export function joinPath(dir: string, name: string): string {
  const d = dir.replace(/[\\\/]+$/, "");
  return `${d}\\${name}`;
}

// ─── Lang helpers ─────────────────────────────────────────────────────────────

// Codes ISO 639-2/B (« fre », « dut »…) → 639-2/T, seul accepté par Intl.DisplayNames pour les langues hors LANG_NAMES.
const ISO_B_TO_T: Record<string, string> = {
  alb: "sqi", arm: "hye", baq: "eus", bur: "mya", cze: "ces", dut: "nld", fre: "fra", geo: "kat", ger: "deu",
  gre: "ell", ice: "isl", mac: "mkd", may: "msa", per: "fas", rum: "ron", slo: "slk", tib: "bod", wel: "cym", chi: "zho",
};
let displayNames: Intl.DisplayNames | null | undefined;

/** Nom français d'une langue : table de l'app d'abord, puis Intl (toutes les langues ISO), sinon le code en majuscules. */
export function langName(code: string): string {
  if (code === ALL_LANGS) return "Toutes les langues";
  const known = LANG_NAMES[code];
  if (known) return known;
  try {
    displayNames ??= typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["fr"], { type: "language" }) : null;
    const c = code.toLowerCase();
    const name = displayNames?.of(ISO_B_TO_T[c] ?? c);
    if (name && name.toLowerCase() !== c) return name.charAt(0).toUpperCase() + name.slice(1);
  } catch { /* code invalide pour Intl : repli ci-dessous */ }
  return code.toUpperCase();
}

export function codecDefault(codecName: string): string {
  return COPY_BY_DEFAULT.includes(codecName.toLowerCase()) ? "copy" : "aac";
}

// ─── Formatage saison/épisode ─────────────────────────────────────────────────

/** "E1180" (épisode absolu, sans saison — voir `formatEpisodeOnly`). */
const E_ONLY_RE = /^E(\d{2,4})$/;

export function formatSeasonEpisode(
  raw: string,
  format: SeasonEpisodeFormat,
  episodeFormat: EpisodeOnlyFormat = "EP1180",
): string {
  if (!raw) return raw;

  // Aucune saison détectée à la source (ex: "One Piece EP1180" → "E1180") :
  // ce cas ne matche jamais SE_RANGE_RE (qui exige un "S"), on le traite
  // donc à part, sans jamais toucher au format S/E classique ci-dessous.
  if (E_ONLY_RE.test(raw)) return formatEpisodeOnly(raw, episodeFormat);

  const m = raw.match(SE_RANGE_RE);
  if (!m) return raw;
  const season = parseInt(m[1], 10);
  const ep1 = parseInt(m[2], 10);
  const ep2 = m[3] !== undefined ? parseInt(m[3], 10) : null;
  switch (format) {
    case "S1E01":
      return ep2 !== null
        ? `S${season}E${pad2(ep1)}-E${pad2(ep2)}`
        : `S${season}E${pad2(ep1)}`;
    case "S1 E01":
      return ep2 !== null
        ? `S${season} E${pad2(ep1)}-E${pad2(ep2)}`
        : `S${season} E${pad2(ep1)}`;
    case "1x01":
      return ep2 !== null
        ? `${season}x${pad2(ep1)}-${pad2(ep2)}`
        : `${season}x${pad2(ep1)}`;
    case "S01E01":
    default:
      return raw;
  }
}

/**
 * Formate un épisode SANS saison détectée (ex : "E1180" → "EP1180",
 * "EP 1180", "EP.1180" ou "EP-1180" selon `format`). N'a aucun effet sur
 * les fichiers dont une saison a été reconnue (ceux-ci passent par
 * `formatSeasonEpisode` / le format S/E classique).
 */
export function formatEpisodeOnly(
  raw: string,
  format: EpisodeOnlyFormat,
): string {
  if (!raw) return raw;
  const m = raw.match(E_ONLY_RE);
  if (!m) return raw;
  const ep = m[1]; // pas de re-padding : on garde le nombre de chiffres extrait par le backend
  switch (format) {
    case "EP 1180": return `EP ${ep}`;
    case "EP.1180": return `EP.${ep}`;
    case "EP-1180": return `EP-${ep}`;
    case "EP1180":
    default:        return `EP${ep}`;
  }
}

// ─── Tag audio ────────────────────────────────────────────────────────────────

/**
 * Tag de langue du nom de sortie (VF, VFQ, VOSTFR, MULTI…).
 *
 * Délègue au moteur de règles `computeLangTag` : la sémantique est portée par
 * le `mapping` (éditable dans Renommage → Tags de langue). Sans mapping, le
 * mapping par défaut reproduit exactement l'ancien comportement codé en dur.
 *
 * Les listes de langues acceptent des chaînes ("fre") ou des `LangEntry`
 * ({ lang: "fre", region: "CA" }). La sélection (`selAudio`/`selSubs`) porte
 * sur le code langue ; la région ne sert qu'à choisir le tag.
 */
export function computeTag(
  fileAudioLangs: (string | LangEntry)[],
  fileSubLangs: (string | LangEntry)[],
  selAudio: Set<string>,
  selSubs: Set<string>,
  mapping: LangTagMapping = DEFAULT_LANG_TAG_MAPPING,
): string {
  const toEntry = (l: string | LangEntry): LangEntry => (typeof l === "string" ? { lang: l } : l);
  const audio = fileAudioLangs.map(toEntry).filter((e) => selAudio.has(e.lang));
  const subs  = fileSubLangs.map(toEntry).filter((e) => selSubs.has(e.lang));
  return computeLangTag({ audio, subs }, mapping);
}

export function computeAudioTag(
  streams: StreamInfo[],
  selAudio: Set<string>,
  audioCodecRules: AudioCodecRules,
): string {
  const defaultRule = audioCodecRules["__default__"] ?? { action: "reencode", targetCodec: "aac" };

  const resultCodecs = new Set<string>();

  const audioStreams = streams.filter(
    (s) => s.codec_type === "audio" && selAudio.has(s.language),
  );

  // Fallback : si aucun stream ne correspond aux langues sélectionnées,
  // on prend tous les streams audio (même comportement que le backend).
  const targets = audioStreams.length > 0
    ? audioStreams
    : streams.filter((s) => s.codec_type === "audio");

  for (const s of targets) {
    const srcCodec = s.codec_name.toLowerCase();
    const rule = audioCodecRules[srcCodec] ?? defaultRule;

    if (rule.action === "copy") {
      // On affiche le codec source tel quel (normalisé en majuscules)
      const displayName: Record<string, string> = {
        aac:       "AAC",
        ac3:       "AC3",
        eac3:      "EAC3",
        dts:       "DTS",
        truehd:    "TrueHD",
        flac:      "FLAC",
        mp3:       "MP3",
        opus:      "OPUS",
        vorbis:    "Vorbis",
        pcm_s16le: "PCM",
        pcm_s24le: "PCM",
      };
      resultCodecs.add(displayName[srcCodec] ?? s.codec_name.toUpperCase());
    } else {
      // Réencodage → on affiche le codec cible
      const targetMap: Record<string, string> = {
        aac:  "AAC",
        ac3:  "AC3",
        opus: "OPUS",
      };
      resultCodecs.add(targetMap[rule.targetCodec] ?? rule.targetCodec.toUpperCase());
    }
  }

  if (resultCodecs.size === 0) return "AAC";
  // Si tous les codecs résultants sont identiques, on n'affiche qu'une fois
  return [...resultCodecs].sort().join("-");
}

/** Équivalent H.264 de la variante HEVC choisie : H265 → H264, H.265 → H.264, HEVC → AVC. */
export function h264TagFor(codecFormat: string): string {
  switch (codecFormat) {
    case "H.265": return "H.264";
    case "HEVC":  return "AVC";
    default:      return "H264";
  }
}

export function computeVideoCodecTag(
  streams: StreamInfo[],
  videoMode: VideoMode,
  codecFormat: string,
  videoCodec: VideoCodec = "hevc",
): string {
  if (videoMode === "encode") return videoCodec === "h264" ? h264TagFor(codecFormat) : codecFormat;
  const video = streams.find((s) => s.codec_type === "video");
  if (!video) return codecFormat;
  const MAP: Record<string, string> = {
    hevc:        "H265",
    h265:        "H265",
    h264:        "H264",
    avc:         "H264",
    av1:         "AV1",
    vp9:         "VP9",
    vp8:         "VP8",
    mpeg2video:  "MPEG2",
    mpeg4:       "MPEG4",
    xvid:        "XviD",
    divx:        "DivX",
    theora:      "Theora",
    vc1:         "VC-1",
    wmv3:        "WMV",
  };
  return MAP[video.codec_name.toLowerCase()] ?? video.codec_name.toUpperCase();
}

// ─── Définition détectée (repli du tag « résolution ») ──────────────────────

/**
 * Libellé de définition d'une vidéo, pour le tag `{resolution}` quand le nom source n'en donne aucune.
 * Largeur OU hauteur, comme `resolutionBucket` : un film en 1920×800 (bandes noires rognées) reste du 1080p.
 * Sous le 720p : 576p (PAL) ou 480p. Vide si la taille est inconnue.
 */
export function definitionLabel(width?: number, height?: number): string {
  const w = width ?? 0;
  const h = height ?? 0;
  if (w <= 0 && h <= 0) return "";
  if (w >= 3200 || h >= 2000) return "2160p";
  if (w >= 1800 || h >= 1000) return "1080p";
  if (w >= 1200 || h >= 700) return "720p";
  if (h >= 540) return "576p";
  return "480p";
}

/** Définition du premier flux vidéo, vide si aucun. */
export function definitionOfStreams(streams: readonly StreamInfo[]): string {
  const v = streams.find((s) => s.codec_type === "video");
  return v ? definitionLabel(v.width, v.height) : "";
}

/** Le texte mentionne-t-il déjà une qualité (480p, 1080i, 4K, UHD, FHD…) ? */
export function hasQualityHint(text: string): boolean {
  return /(?<![a-z0-9])(?:\d{3,4}[pi]|[248]k|uhd|fhd|qhd)(?![a-z0-9])/i.test(text);
}

/** Hauteur annoncée par un texte (« 1080p », « 4K », « UHD »…) ; `null` s'il n'en annonce aucune. */
function namedHeight(text: string): number | null {
  const m = /(?<![a-z0-9])(?:(\d{3,4})[pi]|(8k)|(4k|uhd)|(2k|qhd)|(fhd))(?![a-z0-9])/i.exec(text);
  if (!m) return null;
  return m[1] ? Number(m[1]) : m[2] ? 4320 : m[3] ? 2160 : m[4] ? 1440 : 1080;
}

/**
 * Définition mesurée quand le texte en annonce une autre ; vide s'ils s'accordent ou dans le doute. Mêmes seuils que
 * `definitionLabel` : 1920×800 reste du 1080p. Sous le 720p et en 1440p, le nom est plus précis que la mesure : on le garde.
 */
export function contradictedResolution(text: string, streams: readonly StreamInfo[]): string {
  const said = namedHeight(text);
  const real = definitionOfStreams(streams);
  const measured = parseInt(real, 10);
  if (said === null || !real || said === measured || (said < 720 && measured < 720)) return "";
  const width = streams.find((s) => s.codec_type === "video")?.width ?? 0;
  if ((said === 1440 && width >= 2400) || (said === 4320 && width >= 7000)) return "";
  return real;
}

/**
 * Nom nettoyé dont la résolution est corrigée si la vidéo dit le contraire (ALE-156), et complétée par la définition détectée, quand ni le nom source
 * (résolution extraite) ni le titre ne donnent déjà de qualité. Même objet rendu sinon.
 */
export function withDetectedResolution(cleaned: CleanedName, streams: readonly StreamInfo[]): CleanedName {
  const real = contradictedResolution(cleaned.resolution, streams);
  if (real) return { ...cleaned, resolution: real };
  if (cleaned.resolution.trim() || hasQualityHint(cleaned.title)) return cleaned;
  const resolution = definitionOfStreams(streams);
  return resolution ? { ...cleaned, resolution } : cleaned;
}

// ─── Construction du nom de sortie ───────────────────────────────────────────

/**
 * Résout la valeur de chaque tag (casse, formats, etc. déjà appliqués).
 * Partagée par `buildOutputName` (ordre de tags) et
 * `buildOutputNameFromTemplate` (template libre).
 */
export function buildTagValues(
  cleaned: CleanedName,
  tag: string,
  seFormat: SeasonEpisodeFormat = "S01E01",
  audioTag: string = "AAC",
  team: string = "",
  options: NamingOptions = {},
  hdrOverride?: string,
): Record<TagId, string> {
  const {
    resolutionCase  = "upper",
    titleCase       = "original",
    codecFormat     = "H265",
    sourceCase      = "original",
    yearFormat      = "parentheses",
    webSourceFormat = "WEB-DL",
    dcpSourceFormat = "DCP",
    providerCase    = "upper",
    keepJapaneseVer = false,
    bitDepthFormat  = "10bit",
    audioCodecStyle = "codec",
    videoMode       = "encode",
    videoCodec      = "hevc",
    episodeFormat   = "EP1180",
  } = options;

  // Titre / année TMDB (si le réglage et la confiance le permettent) à la place du nom nettoyé.
  cleaned = applyTmdbToCleaned(cleaned, options.tmdb);

  const applyTitleCase = (t: string): string => {
    switch (titleCase) {
      case "upper": return t.toUpperCase();
      case "lower": return t.toLowerCase();
      case "title": return t.replace(/\b\w/g, (c) => c.toUpperCase());
      case "title_small": return smallWordsTitleCase(t);
      default:      return t;
    }
  };

  const applyResCase = (r: string): string =>
    resolutionCase === "lower" ? r.toLowerCase() : r.toUpperCase();

  const applyWebFormat = (s: string): string => {
    switch (webSourceFormat) {
      case "WEBDL":
        return s.replace(/[-\s]/g, "").toUpperCase();
      case "Web-DL": {
        const map: Record<string, string> = {
          "WEB-DL": "Web-DL",
          "WEBRip": "Web-Rip",
          "WEB":    "Web",
        };
        return map[s] ?? s;
      }
      default:
        return s;
    }
  };

  const applySourceCase = (s: string): string => {
    if (/^WEB(?:-?DL|-?Rip)?$/i.test(s)) return applyWebFormat(s); // pas /^WEB/i : « WEB-HR » perso ne doit pas être déformé
    if (s === "DCP") return dcpSourceFormat;
    switch (sourceCase) {
      case "upper": return s.toUpperCase();
      case "lower": return s.toLowerCase();
      default:      return s;
    }
  };

  const yearValue = !cleaned.year ? ""
    : yearFormat === "parentheses" ? `(${cleaned.year})`
    : yearFormat === "brackets" ? `[${cleaned.year}]`
    : cleaned.year;

  const stripDuplicateYear = (t: string): string => {
    if (!cleaned.year) return t;
    const escapedYear = cleaned.year.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return t
      .replace(new RegExp(`[\\s.,_-]*[([]?${escapedYear}[)\\]]?\\s*$`), "")
      .trim();
  };

  const titleBase = stripDuplicateYear(applyTitleCase(cleaned.title));

  const values: Record<TagId, string> = {
    title:      titleBase,
    year:       yearValue,
    tmdbid:     tmdbIdTag(options.tmdb),
    se:         formatSeasonEpisode(cleaned.season_episode, seFormat, episodeFormat),
    edition:    cleaned.edition ?? "",
    audio:      tag,
    resolution: applyResCase(cleaned.resolution),
    provider:   providerCase === "hidden" ? "" :
                providerCase === "lower"  ? cleaned.provider.toLowerCase() :
                providerCase === "upper"  ? cleaned.provider.toUpperCase() :
                cleaned.provider, // "original" : inchangé
    source:     applySourceCase(cleaned.source),
    hdr: hdrOverride ?? cleaned.hdr ?? "",
    codec:      codecFormat,
    // Copie : profondeur inconnue ; H.264 NVENC : 8 bits → aucun tag « 10bit ».
    bitdepth:   videoMode === "copy" || videoCodec === "h264" ? "" : bitDepthFormat,
    audioCodec: formatAudioCodecTag(audioTag, audioCodecStyle),
    team:       team.trim(),
    japver:     keepJapaneseVer ? "(Japanese ver.)" : "",
  };

  return values;
}

// ─── Options de format (casse « petits mots », codecs Dolby, accents) ────────

/** Petits mots laissés en minuscules par la casse « Titre (petits mots) » (français et anglais), hors premier mot. */
const SMALL_WORDS = new Set([
  "de", "du", "des", "la", "le", "les", "l", "d", "et", "ou", "à", "au", "aux", "en", "un", "une", "sur", "par", "pour",
  "dans", "avec", "sans", "of", "the", "and", "or", "a", "an", "in", "on", "at", "to", "for", "by", "vs",
]);

/** « le seigneur DES anneaux » → « Le Seigneur des Anneaux » ; le premier mot garde toujours sa majuscule. */
export function smallWordsTitleCase(t: string): string {
  let first = true;
  return t.replace(/[\p{L}\p{N}]+/gu, (w) => {
    const lower = w.toLowerCase();
    const keepSmall = !first && SMALL_WORDS.has(lower);
    first = false;
    return keepSmall ? lower : w.charAt(0).toUpperCase() + w.slice(1);
  });
}

const DOLBY_NAMES: Readonly<Record<string, string>> = { AC3: "DD", EAC3: "DDP" };
const CODEC_NAMES: Readonly<Record<string, string>> = { DD: "AC3", DDP: "EAC3" };

/** « AC3-EAC3 » en style Dolby → « DD-DDP » (et l'inverse en style codec) ; les autres codecs sont inchangés. */
export function formatAudioCodecTag(tag: string, style: "codec" | "dolby"): string {
  const map = style === "dolby" ? DOLBY_NAMES : CODEC_NAMES;
  return tag.split("-").map((c) => map[c.toUpperCase()] ?? c).join("-");
}

/** Retire les accents (« Pokémon » → « Pokemon ») et les ligatures (« œ » → « oe »). */
export function stripAccents(s: string): string {
  return s
    .replace(/œ/g, "oe").replace(/Œ/g, "OE").replace(/æ/g, "ae").replace(/Æ/g, "AE").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");
}

export function buildOutputName(
  cleaned: CleanedName,
  tag: string,
  seFormat: SeasonEpisodeFormat = "S01E01",
  audioTag: string = "AAC",
  tagOrder: TagId[] = DEFAULT_TAG_ORDER,
  team: string = "",
  options: NamingOptions = {},
  hdrOverride?: string,
): string {
  const {
    disabledTags = new Set<TagId>(),
    tagSeparator = " ",
    tmdbIdInName = false,
  } = options;

  const values = buildTagValues(cleaned, tag, seFormat, audioTag, team, options, hdrOverride);

  const sep = tagSeparator;
  const escapedSep = sep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const out = tagOrder
    .filter((id) => !disabledTags.has(id) && (id !== "tmdbid" || tmdbIdInName))
    .map((id) => values[id])
    .filter(Boolean)
    .map((v) => (sep === " " ? v : v.replace(/\s+/g, sep)))
    .join(sep)
    .replace(new RegExp(`${escapedSep}{2,}`, "g"), sep)
    .trim();
  return options.stripAccents ? stripAccents(out) : out;
}

// ─── Template libre ───────────────────────────────────────────────────────────

/** Variable avec modificateur facultatif : `{title}`, `{title:upper}`, `{edition:[]}`. */
const VAR_RE = /\{(\w+)(?::([^{}]*))?\}/g;

/** Variables propres au gabarit (pas de tag équivalent dans le mode « tags »). */
export type TemplateExtraId = "original" | "channels" | "container" | "kind";
export type TemplateExtras = Partial<Record<TemplateExtraId, string>>;
export const TEMPLATE_EXTRA_VARIABLES: readonly { id: TemplateExtraId; token: string; label: string }[] = [
  { id: "original",  token: "{original}",  label: "Nom d'origine" },
  { id: "channels",  token: "{channels}",  label: "Canaux audio (5.1, 2.0…)" },
  { id: "container", token: "{container}", label: "Conteneur (MKV, MP4)" },
  { id: "kind",      token: "{kind}",      label: "Type (Film, Série, Anime)" },
];

/**
 * Modèle « Nom d'origine » : le nom du fichier source, repris lettre pour lettre (ni séparateur, ni accents, ni
 * nettoyage). Avec un autre bloc à côté, `{original}` redevient une variable comme les autres.
 */
export const ORIGINAL_TEMPLATE = "{original}";

/** Nom d'un fichier sans son extension (« IMG_4821.mov » → « IMG_4821 »). */
export function originalNameOf(filename: string | undefined): string {
  return (filename ?? "").replace(/\.[a-z0-9]{1,5}$/i, "");
}

const KNOWN_VARS = new Set<string>([...DEFAULT_TAG_ORDER, ...TEMPLATE_EXTRA_VARIABLES.map((v) => v.id)]);

/**
 * Modificateurs d'une variable : casse (`upper`, `lower`, `title`) ou habillage (`()`, `[]`) ajouté seulement
 * si la valeur n'est pas vide. Sur `{year}`, l'habillage s'applique à l'année brute : `{year:[]}` → « [2010] ».
 */
export const TEMPLATE_MODIFIERS: readonly { id: string; label: string }[] = [
  { id: "upper", label: "MAJUSCULES" },
  { id: "lower", label: "minuscules" },
  { id: "title", label: "Majuscule à chaque mot" },
  { id: "()",    label: "Entre parenthèses si non vide" },
  { id: "[]",    label: "Entre crochets si non vide" },
];
const KNOWN_MODIFIERS = new Set(TEMPLATE_MODIFIERS.map((m) => m.id));

/** Liste des variables disponibles dans un template (`{title}`, `{year}`…, puis celles propres au gabarit). */
export const TEMPLATE_VARIABLES: { id: TagId | TemplateExtraId; token: string; label: string }[] = [
  ...DEFAULT_TAG_ORDER.map((id) => ({ id, token: `{${id}}`, label: TAG_LABELS[id] })),
  ...TEMPLATE_EXTRA_VARIABLES,
];

/**
 * Variables (ou modificateurs) inconnus du template : `titel` pour `{titel}`, `title:gras` pour `{title:gras}`.
 * Ils restent visibles tels quels dans le nom, pour que l'erreur se voie.
 */
export function findUnknownVariables(template: string): string[] {
  const unknown = new Set<string>();
  for (const m of template.matchAll(VAR_RE)) {
    if (!KNOWN_VARS.has(m[1])) unknown.add(m[1]);
    else if (m[2] !== undefined && !KNOWN_MODIFIERS.has(m[2])) unknown.add(`${m[1]}:${m[2]}`);
  }
  return [...unknown];
}

/** Valeur d'une variable après modificateur ; `null` = modificateur inconnu (le jeton reste affiché). */
function applyTemplateModifier(value: string, mod: string | undefined, raw: string): string | null {
  switch (mod) {
    case undefined: return value;
    case "upper":   return value.toUpperCase();
    case "lower":   return value.toLowerCase();
    case "title":   return value.replace(/(^|[\s.\-_])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
    case "()":      return raw ? `(${raw})` : "";
    case "[]":      return raw ? `[${raw}]` : "";
    default:        return null;
  }
}

/** Valeurs propres au gabarit pour un fichier : nom d'origine, canaux (piste audio la plus riche), conteneur, type. */
export function templateExtrasOf(
  file: Pick<AppFile, "streams" | "output_ext"> & Partial<Pick<AppFile, "filename">>,
  kind: MediaKind,
): TemplateExtras {
  const maxChannels = Math.max(0, ...(file.streams ?? []).filter((s) => s.codec_type === "audio").map((s) => s.channels ?? 0));
  return {
    original: originalNameOf(file.filename),
    channels: CHANNELS[maxChannels] ?? "",
    container: (file.output_ext ?? "").replace(/^\./, "").toUpperCase(),
    kind: MEDIA_KIND_LABELS[kind],
  };
}

/**
 * Le fichier est-il classé « animé » ? Délègue au résolveur unique (`resolveDetection`) : correction
 * manuelle, verdict de la base distante, sinon heuristique par score (langue des pistes, numérotation des
 * épisodes, nom du fichier source, durée). Les champs autres que `audio_langs` sont facultatifs.
 */
export function isAnimeFile(
  file: Pick<AppFile, "audio_langs"> & Partial<Pick<AppFile, "filename" | "duration_secs" | "cleaned" | "content_kind_override" | "remote_kind" | "remote_state">>,
): boolean {
  return resolveDetection(file).kind === "anime";
}

/**
 * Choisit le template à appliquer.
 * - pas de S/E → film (même pour un film d'animation : le template anime
 *   n'a pas de champ année)
 * - S/E + audio japonais → anime, sinon série.
 */
export function detectMediaKind(
  cleaned: CleanedName | undefined,
  isAnime: boolean,
): MediaKind {
  if (!cleaned) return isAnime ? "anime" : "series";
  if (!cleaned.season_episode) return "movie";
  return isAnime ? "anime" : "series";
}

/**
 * Construit le nom depuis un template libre : "{title} {year} {team}".
 *
 * - variable vide → remplacée par "" ; espaces doublons et délimiteurs vides
 *   (`()`, `[]`) nettoyés, séparateurs orphelins de fin retirés ;
 * - `({year})` écrit à la main force des parenthèses autour de l'année brute ;
 * - modificateurs : `{title:upper}`, `{title:lower}`, `{title:title}`, `{edition:[]}`, `{year:()}` ;
 * - bloc optionnel `<…>` : tout son texte disparaît si toutes ses variables sont vides
 *   (`<- {edition}>`), sinon il est gardé sans les chevrons ;
 * - variable (ou modificateur) inconnue laissée telle quelle pour que l'erreur soit visible ;
 * - caractères interdits dans un nom de fichier retirés du texte du template (hors variables) ;
 * - `tagSeparator` s'applique aux espaces du template et des valeurs ;
 * - `extras` : variables propres au gabarit (`{original}`, `{channels}`, `{container}`, `{kind}`) ;
 * - `{original}` seul : le nom source tel quel, sans aucune mise en forme.
 */
export function buildOutputNameFromTemplate(
  template: string,
  cleaned: CleanedName,
  tag: string,
  seFormat: SeasonEpisodeFormat = "S01E01",
  audioTag: string = "AAC",
  team: string = "",
  options: NamingOptions = {},
  hdrOverride?: string,
  extras: TemplateExtras = {},
): string {
  if (template.trim() === ORIGINAL_TEMPLATE && extras.original) return extras.original;
  const sep = options.tagSeparator ?? " ";
  const rawYear = applyTmdbToCleaned(cleaned, options.tmdb).year ?? "";
  const values: Record<string, string> = {
    ...buildTagValues(cleaned, tag, seFormat, audioTag, team, options, hdrOverride),
    original: extras.original ?? "",
    channels: extras.channels ?? "",
    container: extras.container ?? "",
    kind: extras.kind ?? "",
    __yearParen: rawYear ? `(${rawYear})` : "",
  };

  const fillValue = (v: string) => (sep === " " ? v : v.replace(/\s+/g, sep));
  /** Valeur finale d'un jeton `{key:mod}`, ou `null` s'il est inconnu (laissé tel quel). */
  const resolve = (key: string, mod: string | undefined): string | null => {
    if (!(key in values)) return null;
    const v = applyTemplateModifier(values[key], mod, key === "year" ? rawYear : values[key]);
    return v === null ? null : fillValue(v);
  };

  const tpl = template
    .replace(/\(\s*\{year\}\s*\)/g, "{__yearParen}")
    // Blocs optionnels : supprimés si toutes leurs variables sont vides (une variable inconnue compte comme remplie).
    .replace(/<([^<>]*)>/g, (_, inner: string) => {
      const vars = [...inner.matchAll(VAR_RE)];
      if (vars.length === 0) return inner;
      return vars.some((m) => resolve(m[1], m[2]) !== "") ? inner : "";
    })
    // Caractères interdits retirés du texte libre, jamais des variables (« : » y sépare le modificateur).
    .replace(/(\{\w+(?::[^{}]*)?\})|[<>:"/\\|?*]/g, (_, token: string | undefined) => token ?? "");

  let out = tpl
    .replace(VAR_RE, (whole, key: string, mod: string | undefined) => resolve(key, mod) ?? whole)
    // Une variable vide en tête / fin de délimiteur ne laisse pas d'espace : « [ HDR10] » → « [HDR10] ».
    .replace(/([([])\s+/g, "$1")
    .replace(/\s+([)\]])/g, "$1")
    .replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s._-]+|[\s._-]+$/g, "");

  if (sep !== " ") {
    const escapedSep = sep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out
      .replace(/ /g, sep)
      .replace(new RegExp(`${escapedSep}{2,}`, "g"), sep);
  }
  return options.stripAccents ? stripAccents(out.trim()) : out.trim();
}

export function applySeFormat(
  file: AppFile,
  seFormat: SeasonEpisodeFormat,
  team: string = "",
  options: NamingOptions = {},
  templates: NamingTemplate = DEFAULT_TEMPLATES,
): string {
  if (file.cleaned) {
    // Nom source sans qualité / sans année : définition détectée et année TMDB (comme `computeFileOutputName`).
    const cleaned = withDetectedResolution(
      options.tmdbYearFallback === false ? file.cleaned : withTmdbYear(file.cleaned, file.remote_kind, file.remote_state),
      file.streams ?? [],
    );
    // Tags issus du mapping (personnalisables) + tags historiques : un tag
    // renommé (MULTi, VF-QC…) est donc bien retrouvé dans le nom existant.
    const tag = extractLangTag(
      file.output_name,
      options.langTagMapping ?? DEFAULT_LANG_TAG_MAPPING,
    );
    // DD / DDP (style Dolby) sont relus comme AC3 / EAC3 : le style choisi est réappliqué ensuite.
    const AUDIO_CODECS = ["AAC", "AC3", "EAC3", "DD", "DDP", "DTS", "FLAC", "OPUS", "MP3", "TrueHD"];
    const found =
      AUDIO_CODECS.find((c) =>
        new RegExp(`\\b${c}\\b`, "i").test(file.output_name),
      ) ?? "AAC";
    const audioTag = formatAudioCodecTag(found, "codec");
    const kind = file.content_kind_override ?? detectMediaKind(file.cleaned, isAnimeFile(file));
    return buildOutputNameFromTemplate(
      templates[kind],
      cleaned,
      tag,
      seFormat,
      audioTag,
      team,
      options,
      file.hdr_format,
      templateExtrasOf(file, kind),
    );
  }
  return file.output_name.replace(
    /S(\d{1,2})E(\d{2,})(?:-E(\d{2,}))?/gi,
    (_, s, e1, e2) => {
      const raw = e2
        ? `S${s.padStart(2, "0")}E${e1}-E${e2}`
        : `S${s.padStart(2, "0")}E${e1}`;
      return formatSeasonEpisode(raw, seFormat);
    },
  );
}