// blockSettingsModel.ts — page Nommage › Nom de sortie : les réglages de mise en forme rangés par bloc du nom.
// Chaque bloc (variable du gabarit) porte ses propres réglages : la casse de la
// résolution sur la ligne Résolution, le format de l'année sur la ligne Année… Les réglages qui ne concernent aucun
// bloc (séparateur, accents) restent à part (`GLOBAL_OPTIONS`).
// Pur : décrit les lignes et leurs choix ; le composant relie chaque réglage (`OptionId`) au store.

import { SEASON_EPISODE_FORMATS, EPISODE_ONLY_FORMATS, TAG_LABELS, TEMPLATE_EXTRA_VARIABLES, type TemplateExtraId } from "#lib/stores/naming";
import { TITLE_SOURCE_CHOICES } from "#lib/stores/tmdbNaming";
import type { TagId } from "#lib/stores/types";

export type BlockId = TagId | TemplateExtraId;

/** Réglage relié au store par le composant (un getter + un setter de `encoder`). */
export type OptionId =
  | "titleCase" | "titleSource" | "yearFormat" | "tmdbYearFallback" | "seasonEpisodeFormat" | "episodeFormat"
  | "resolutionCase" | "providerCase" | "webSourceFormat" | "dcpSourceFormat" | "sourceCase" | "codecFormat" | "bitDepthFormat"
  | "audioCodecStyle" | "team" | "keepJapaneseVer" | "tmdbIdInName" | "tagSeparator" | "stripAccents";

export interface Choice { id: string; label: string; hint?: string }

export type BlockOption =
  /** Peu de choix courts : boutons côte à côte. */
  | { id: OptionId; label: string; kind: "segmented"; choices: readonly Choice[] }
  /** Liste plus longue : liste déroulante. */
  | { id: OptionId; label: string; kind: "select"; choices: readonly Choice[] }
  | { id: OptionId; label: string; kind: "switch"; hint?: string }
  | { id: OptionId; label: string; kind: "text"; placeholder: string };

export interface BlockDef {
  id: BlockId;
  /** Nom court affiché sur la ligne (sans les exemples entre parenthèses de `TAG_LABELS`). */
  label: string;
  /** Quelques mots ou exemples, pour choisir le bloc dans le menu « Ajouter un bloc ». */
  example: string;
  /** Ce que contient le bloc ; affiché sur la ligne du bloc sélectionné, ou à la place des réglages s'il n'en a pas. */
  description: string;
  options: readonly BlockOption[];
  /** Lien vers une autre page du Nommage (tags de langue). */
  link?: { label: string; window: "renaming-langtags" };
}

const shortLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, "") || label;
const seg = (id: OptionId, label: string, choices: readonly Choice[]): BlockOption => ({ id, label, kind: "segmented", choices });
const sel = (id: OptionId, label: string, choices: readonly Choice[]): BlockOption => ({ id, label, kind: "select", choices });

// Choix repris de l'ancienne page « Mise en forme » (mêmes valeurs, mêmes libellés).
export const TITLE_CASE_CHOICES: readonly Choice[] = [
  { id: "original", label: "Original" },
  { id: "upper", label: "MAJUSCULES" },
  { id: "lower", label: "minuscules" },
  { id: "title", label: "Titre" },
  { id: "title_small", label: "Titre (petits mots)", hint: "de, la, of… en minuscules" },
];
export const YEAR_CHOICES: readonly Choice[] = [
  { id: "parentheses", label: "(2024)" }, { id: "plain", label: "2024" }, { id: "brackets", label: "[2024]" },
];
export const RES_CHOICES: readonly Choice[] = [{ id: "upper", label: "1080P" }, { id: "lower", label: "1080p" }];
export const CODEC_CHOICES: readonly Choice[] = [{ id: "H265", label: "H265" }, { id: "H.265", label: "H.265" }, { id: "HEVC", label: "HEVC" }];
export const SOURCE_CHOICES: readonly Choice[] = [{ id: "original", label: "BluRay" }, { id: "upper", label: "BLURAY" }, { id: "lower", label: "bluray" }];
export const WEB_CHOICES: readonly Choice[] = [{ id: "WEB-DL", label: "WEB-DL" }, { id: "WEBDL", label: "WEBDL" }, { id: "Web-DL", label: "Web-DL" }];
export const DCP_CHOICES: readonly Choice[] = [
  { id: "DCP", label: "DCP" }, { id: "dcp", label: "dcp" }, { id: "DCPRip", label: "DCPRip" }, { id: "DCP-Rip", label: "DCP-Rip" },
];
export const PROVIDER_CHOICES: readonly Choice[] = [
  { id: "original", label: "Original" }, { id: "upper", label: "AMZN" }, { id: "lower", label: "amzn" }, { id: "hidden", label: "Masquée" },
];
export const SEP_CHOICES: readonly Choice[] = [
  { id: " ", label: "Espace" }, { id: ".", label: "Point" }, { id: "_", label: "Underscore" }, { id: "-", label: "Tiret" },
];
export const BITDEPTH_CHOICES: readonly Choice[] = [{ id: "10bit", label: "10bit" }, { id: "10-bit", label: "10-bit" }, { id: "10Bit", label: "10Bit" }];
export const AUDIO_STYLE_CHOICES: readonly Choice[] = [{ id: "codec", label: "AC3 · EAC3" }, { id: "dolby", label: "DD · DDP" }];
const SE_CHOICES: readonly Choice[] = SEASON_EPISODE_FORMATS.map((f) => ({ id: f.value, label: f.label }));
const EP_CHOICES: readonly Choice[] = EPISODE_ONLY_FORMATS.map((f) => ({ id: f.value, label: f.label }));
const SOURCE_TITLE_CHOICES: readonly Choice[] = TITLE_SOURCE_CHOICES.map((c) => ({ id: c.value, label: c.label, hint: c.hint }));

const EXAMPLES: Record<BlockId, string> = {
  title: "Le nom du film ou de la série",
  year: "(2024), 2024 ou [2024]",
  tmdbid: "{tmdb-129}, pour Plex et Jellyfin",
  se: "S01E01, EP12…",
  edition: "Director's Cut, IMAX, Remastered…",
  audio: "VF, VOSTFR, MULTI : d'après les pistes gardées",
  resolution: "1080p, 2160p…",
  provider: "Où la vidéo a été diffusée : Netflix, Amazon…",
  source: "BluRay, WEB-DL, DCP, HDTV…",
  hdr: "HDR10, HLG, Dolby Vision",
  codec: "H265, H264…",
  bitdepth: "10bit",
  audioCodec: "AAC, EAC3, FLAC…",
  team: "Votre nom d'équipe",
  japver: "La mention « (Japanese ver.) » du titre",
  original: "Le nom du fichier source, tel quel",
  channels: "2.0, 5.1…",
  container: "MKV ou MP4",
  kind: "Film, Série ou Anime",
};

const EXTRA_DESCRIPTIONS: Record<TemplateExtraId, string> = {
  original: "Nom du fichier source, sans son extension. Seul dans le nom, il est repris lettre pour lettre.",
  channels: "2.0, 5.1… de la piste audio principale.",
  container: "Extension du fichier de sortie (MKV, MP4).",
  kind: "Film, Série ou Anime, d'après la détection.",
};

const tag = (id: TagId, description: string, options: readonly BlockOption[] = [], extra: Partial<BlockDef> = {}): BlockDef =>
  ({ id, label: shortLabel(TAG_LABELS[id]), example: EXAMPLES[id], description, options, ...extra });

/** Tous les blocs connus, dans l'ordre par défaut du nom, puis les variables propres au gabarit. */
export const BLOCKS: readonly BlockDef[] = [
  tag("title", "Titre de l'œuvre, nettoyé du nom source (ou repris de TMDB selon la source choisie).", [
    sel("titleCase", "Casse", TITLE_CASE_CHOICES),
    sel("titleSource", "Source du titre", SOURCE_TITLE_CHOICES),
  ]),
  tag("year", "Tirée du nom source ; sans année, celle de la fiche TMDB (exacte ou proche) peut la compléter.", [
    seg("yearFormat", "Écriture", YEAR_CHOICES),
    { id: "tmdbYearFallback", label: "Année TMDB si absente", kind: "switch", hint: "Fiche exacte ou proche seulement" },
  ]),
  tag("tmdbid", "« {tmdb-129} » quand l'identifiant TMDB est connu (convention Jellyfin / Plex).", [
    { id: "tmdbIdInName", label: "Dans les trois modèles", kind: "switch", hint: "Ajouté après l'année, ou retiré" },
  ]),
  tag("se", "Saison et épisode ; absents des films.", [
    sel("seasonEpisodeFormat", "Écriture", SE_CHOICES),
    sel("episodeFormat", "Sans saison", EP_CHOICES),
  ]),
  tag("edition", "Director's Cut, IMAX, Remastered… tirée du nom source."),
  tag("audio", "VF, VOSTFR, MULTI… calculé depuis les pistes audio et sous-titres conservées.", [], {
    link: { label: "Tags de langue", window: "renaming-langtags" },
  }),
  tag("resolution", "Tirée du nom source ; s'il n'en donne pas, ou s'il se trompe, la définition mesurée de la vidéo la remplace.", [
    seg("resolutionCase", "Écriture", RES_CHOICES),
  ]),
  tag("provider", "Plateforme d'origine (AMZN, NF, CR…), tirée du nom source.", [
    seg("providerCase", "Écriture", PROVIDER_CHOICES),
  ]),
  tag("source", "WEB-DL, WEBRip, BluRay, Remux, DCP, HDTV… et sources personnalisées.", [
    seg("webSourceFormat", "Sources WEB", WEB_CHOICES),
    seg("dcpSourceFormat", "Sources DCP", DCP_CHOICES),
    seg("sourceCase", "Autres sources", SOURCE_CHOICES),
  ]),
  tag("hdr", "HDR10, HLG, Dolby Vision : lu dans le fichier par l'analyse."),
  tag("codec", "Codec de sortie du préréglage du fichier.", [seg("codecFormat", "Écriture", CODEC_CHOICES)]),
  tag("bitdepth", "Ajoutée aux encodages 10 bits.", [seg("bitDepthFormat", "Écriture", BITDEPTH_CHOICES)]),
  tag("audioCodec", "Codec de la piste audio principale. Les codecs autres que Dolby ne changent pas.", [
    seg("audioCodecStyle", "Codecs Dolby", AUDIO_STYLE_CHOICES),
  ]),
  tag("team", "Repris tel quel ; vide, le bloc disparaît du nom.", [
    { id: "team", label: "Nom", kind: "text", placeholder: "ex : SubsPlease" },
  ]),
  tag("japver", "Mention « (Japanese ver.) » conservée en fin de titre.", [
    { id: "keepJapaneseVer", label: "Garder la mention", kind: "switch" },
  ]),
  ...TEMPLATE_EXTRA_VARIABLES.map((v): BlockDef => ({
    id: v.id,
    label: shortLabel(v.label),
    example: EXAMPLES[v.id],
    description: EXTRA_DESCRIPTIONS[v.id],
    options: [],
  })),
];

const BY_ID = new Map(BLOCKS.map((b) => [b.id, b]));

export function blockDef(id: string): BlockDef | undefined {
  return BY_ID.get(id as BlockId);
}

/**
 * Réglages d'un bloc utiles à la valeur lue : une source WEB, DCP ou autre n'a qu'une écriture qui la concerne. Sans
 * source dans le fichier, toutes restent proposées.
 */
export function optionsFor(def: BlockDef, source: string): readonly BlockOption[] {
  if (def.id !== "source" || !source) return def.options;
  const id: OptionId = /^WEB(?:-?DL|-?Rip)?$/i.test(source) ? "webSourceFormat" : source === "DCP" ? "dcpSourceFormat" : "sourceCase";
  return def.options.filter((o) => o.id === id);
}

/** Réglages qui ne dépendent d'aucun bloc (colonne « Partout dans le nom »). */
export const GLOBAL_OPTIONS: readonly BlockOption[] = [
  { id: "tagSeparator", label: "Entre les blocs", kind: "segmented", choices: SEP_CHOICES },
  { id: "stripAccents", label: "Retirer les accents", kind: "switch", hint: "Pokémon → Pokemon, œ → oe" },
];

export interface BlockRow { def: BlockDef; inName: boolean; options: readonly BlockOption[] }

/**
 * Lignes du tableau : d'abord les blocs du nom, dans leur ordre (un bloc présent deux fois n'a qu'une ligne), puis les
 * autres blocs connus (« absents ») dans l'ordre par défaut.
 */
export function blockRows(inName: readonly string[]): BlockRow[] {
  const seen = new Set<string>();
  const rows: BlockRow[] = [];
  for (const id of inName) {
    const def = BY_ID.get(id as BlockId);
    if (!def || seen.has(id)) continue;
    seen.add(id);
    rows.push({ def, inName: true, options: def.options });
  }
  for (const def of BLOCKS) {
    if (!seen.has(def.id)) rows.push({ def, inName: false, options: def.options });
  }
  return rows;
}
