// outputName.ts — calcul du nom de sortie d'un fichier (langues effectives, tags,
// préréglage propre au fichier). Fonctions pures : les réglages sont passés en
// paramètre (`NamingPrefs`, satisfait tel quel par le store `prefs`), jamais lus
// depuis un store. Regroupe ce qui était dupliqué entre l'ajout de fichiers, le
// rafraîchissement global et le re-nettoyage.

import type { AppFile, CleanedName, LangEntry, LookupState, RemoteKindResult, StreamInfo, TitleSource } from "../types";
import { tmdbNamingOf, withTmdbYear } from "../tmdbNaming";
import type { EncodeSettings } from "../encoding/filePreset";
import {
  type computeTag,
  computeAudioTag,
  computeVideoCodecTag,
  buildOutputNameFromTemplate,
  detectMediaKind,
  templateExtrasOf,
  sortedLangs,
  withDetectedResolution,
} from "../naming";
import type { MediaKind, NamingTemplate } from "../types";
import { collapseByLang, computeLangTag, DEFAULT_LANG_TAG_MAPPING, type LangTagInput } from "./langTags";
import { includedIndexes } from "../encoding/trackEdits";
import type { FileTrackEdits } from "../types";

type BuildArgs = Parameters<typeof buildOutputNameFromTemplate>;
type NamingOptions = NonNullable<BuildArgs[6]>;

/** Réglages de nommage lus par le calcul (sous-ensemble de `prefs`). */
export interface NamingPrefs {
  /** Gabarit du nom par type de contenu (film, série, anime). */
  namingTemplates: NamingTemplate;
  seasonEpisodeFormat: NonNullable<BuildArgs[3]>;
  team: string;
  langOrder: Parameters<typeof sortedLangs>[1];
  langTagMapping: Parameters<typeof computeTag>[4];
  resolutionCase: NamingOptions["resolutionCase"];
  titleCase: NamingOptions["titleCase"];
  titleSource: TitleSource;
  tmdbYearFallback: boolean;
  codecFormat: NonNullable<NamingOptions["codecFormat"]>;
  sourceCase: NamingOptions["sourceCase"];
  yearFormat: NamingOptions["yearFormat"];
  webSourceFormat: NamingOptions["webSourceFormat"];
  dcpSourceFormat: NamingOptions["dcpSourceFormat"];
  tagSeparator: NamingOptions["tagSeparator"];
  providerCase: NamingOptions["providerCase"];
  keepJapaneseVer: NamingOptions["keepJapaneseVer"];
  stripAccents: NamingOptions["stripAccents"];
  bitDepthFormat: NamingOptions["bitDepthFormat"];
  audioCodecStyle: NamingOptions["audioCodecStyle"];
  /** Écriture d'un épisode sans saison (« EP1180 »). */
  episodeFormat?: NamingOptions["episodeFormat"];
  videoMode: NamingOptions["videoMode"];
  /** Réglages effectifs d'un préréglage (= globaux si id vide ou inconnu). */
  settingsFor(presetId?: string | null): EncodeSettings;
}

/** Options de nommage issues des réglages globaux. */
export function buildNamingOptions(p: NamingPrefs): NamingOptions {
  return {
    resolutionCase:  p.resolutionCase,
    titleCase:       p.titleCase,
    tmdbYearFallback: p.tmdbYearFallback,
    codecFormat:     p.codecFormat,
    sourceCase:      p.sourceCase,
    yearFormat:      p.yearFormat,
    webSourceFormat: p.webSourceFormat,
    dcpSourceFormat: p.dcpSourceFormat,
    tagSeparator:    p.tagSeparator,
    providerCase:    p.providerCase,
    keepJapaneseVer: p.keepJapaneseVer,
    stripAccents:    p.stripAccents,
    bitDepthFormat:  p.bitDepthFormat,
    audioCodecStyle: p.audioCodecStyle,
    episodeFormat:   p.episodeFormat,
    videoMode:       p.videoMode,
    langTagMapping:  p.langTagMapping,
  };
}

/**
 * Langues (et régions) réellement en vigueur pour un jeu de streams, en tenant
 * compte des overrides de langue (menu contextuel / FileLangModal) et de région.
 * Sans ça, le tag audio du nom de sortie (VF/VFQ/VOSTFR/MULTI…) resterait calculé
 * sur les valeurs brutes ffprobe et ignorerait les réassignations manuelles.
 * Une entrée par langue (pas de doublon) ; la région n'est conservée que si
 * toutes les pistes de la langue qui en déclarent une sont d'accord.
 */
export function effectiveLangs(
  streams: StreamInfo[],
  overridesForFile: Record<string, string> | undefined,
  codecType: "audio" | "subtitle",
  regionOverridesForFile: Record<string, string> | undefined,
  langOrder: NamingPrefs["langOrder"],
): LangEntry[] {
  const overrides = overridesForFile ?? {};
  const regions   = regionOverridesForFile ?? {};
  const items: LangEntry[] = [];
  for (const s of streams) {
    if (s.codec_type !== codecType) continue;
    const lang   = overrides[s.index] || s.language;
    const region = (s.index in regions ? regions[s.index] : s.region) || undefined;
    items.push({ lang, region });
  }
  const collapsed = collapseByLang(items);
  return sortedLangs(collapsed.map((c) => c.lang), langOrder)
    .map((l) => collapsed.find((c) => c.lang === l)!);
}

/**
 * Pistes réellement conservées (cases cochées / décochées du panneau « Pistes ») : le nom ne doit citer que celles-là.
 * Une piste audio / sous-titres décochée sort des flux du nom ; une piste cochée à la main alors que sa langue ne
 * l'est pas ajoute cette langue aux langues cochées. Sans case modifiée à la main, rien ne change (mêmes objets rendus).
 */
export function applyTrackInclusion(
  streams: StreamInfo[],
  selAudio: Set<string>,
  selSubs: Set<string>,
  audioOverrides: Record<string, string> | undefined,
  subOverrides: Record<string, string> | undefined,
  edits: FileTrackEdits | null | undefined,
): { streams: StreamInfo[]; selAudio: Set<string>; selSubs: Set<string> } {
  const manual = edits && Object.values(edits.edits).some((e) => e.included !== undefined);
  if (!edits || !manual) return { streams, selAudio, selSubs };
  const inclA = includedIndexes(streams, "audio", selAudio, audioOverrides, edits);
  const inclS = includedIndexes(streams, "subtitle", selSubs, subOverrides, edits);
  const outA = new Set(selAudio), outS = new Set(selSubs);
  const kept = streams.filter((s) => {
    if (s.codec_type === "audio") {
      const keep = inclA.has(s.index);
      if (keep) outA.add(audioOverrides?.[s.index] || s.language);
      return keep;
    }
    if (s.codec_type === "subtitle") {
      const keep = inclS.has(s.index);
      if (keep) outS.add(subOverrides?.[s.index] || s.language);
      return keep;
    }
    return true;
  });
  return { streams: kept, selAudio: outA, selSubs: outS };
}

/** Ce qui varie d'un fichier à l'autre dans le calcul du nom. */
export interface FileNameInput {
  /** Nom du fichier source, avec son extension (variable `{original}`). */
  filename?: string;
  cleaned: CleanedName;
  streams: StreamInfo[];
  presetId?: string | null;
  /** Paramètres propres au fichier : passent avant le préréglage (absent = aucun). */
  settings?: EncodeSettings;
  /** Format HDR transmis au gabarit (absent = celui de `cleaned`). */
  hdrFormat?: string;
  /** Langues audio / sous-titres cochées (par fichier, sinon globales). */
  selAudio: Set<string>;
  selSubs: Set<string>;
  audioOverrides?: Record<string, string>;
  subOverrides?: Record<string, string>;
  regionOverrides?: Record<string, string>;
  /** Verdict TMDB stocké sur le fichier (absent tant que la recherche n'a pas répondu). */
  remote?: RemoteKindResult | null;
  remoteState?: LookupState | null;
  /** Langues des sous-titres externes ajoutés (toujours inclus dans la sortie). */
  externalSubLangs?: string[];
  /** Type de contenu, qui choisit le gabarit (absent = déduit du S/E : film sans, série avec). */
  kind?: MediaKind;
  /** Extension de sortie (variable `{container}`). */
  outputExt?: string;
}

/** « VFF » dans le nom source reste « VFF » : la piste seule dit « français », sans préciser la version. */
export function keepVff(tag: string, filename: string | undefined): string {
  return tag === "VF" && /(?:^|[^a-z0-9])(?:VFF|TRUEFRENCH)(?=$|[^a-z0-9])/i.test(filename ?? "") ? "VFF" : tag;
}

/** Pistes gardées d'un fichier, telles que les lisent les règles de langue. */
export function langInputOf(p: Pick<NamingPrefs, "langOrder">, f: FileNameInput): LangTagInput {
  const effAudioLangs = effectiveLangs(f.streams, f.audioOverrides, "audio",    f.regionOverrides, p.langOrder);
  let effSubLangs     = effectiveLangs(f.streams, f.subOverrides,   "subtitle", undefined,         p.langOrder);
  let selSubs         = f.selSubs;
  // Sous-titres externes : toujours inclus, donc comptés dans le tag (MULTI, VOSTFR…).
  const extLangs = (f.externalSubLangs ?? []).filter(Boolean);
  if (extLangs.length > 0) {
    const known = new Set(effSubLangs.map((e) => e.lang));
    const extra = [...new Set(extLangs)].filter((l) => !known.has(l)).map((lang) => ({ lang }) as LangEntry);
    effSubLangs = sortedLangs([...known, ...extra.map((e) => e.lang)], p.langOrder)
      .map((l) => effSubLangs.find((e) => e.lang === l) ?? extra.find((e) => e.lang === l)!);
    selSubs = new Set([...f.selSubs, ...extLangs]);
  }
  return { audio: effAudioLangs.filter((e) => f.selAudio.has(e.lang)), subs: effSubLangs.filter((e) => selSubs.has(e.lang)) };
}

/**
 * Nom de sortie d'un fichier d'après les réglages globaux et son préréglage propre.
 * `templates` : modèles à essayer à la place de ceux enregistrés (exemples de la page « Nom de sortie »).
 */
export function computeFileOutputName(p: NamingPrefs, f: FileNameInput, templates: NamingTemplate = p.namingTemplates): string {
  const own      = f.settings ?? p.settingsFor(f.presetId);   // = réglages globaux si pas de préréglage
  const tag      = keepVff(computeLangTag(langInputOf(p, f), p.langTagMapping ?? DEFAULT_LANG_TAG_MAPPING), f.filename);
  const audioTag = computeAudioTag(f.streams, f.selAudio, own.audioCodecRules);
  const codecTag = computeVideoCodecTag(f.streams, own.videoMode, p.codecFormat, own.videoCodec);
  const kind     = f.kind ?? detectMediaKind(f.cleaned, false);
  return buildOutputNameFromTemplate(
    templates[kind],
    // Nom source sans qualité : `{resolution}` prend la définition détectée de la vidéo ;
    // sans année : celle de la fiche TMDB (exacte ou proche).
    withDetectedResolution(p.tmdbYearFallback ? withTmdbYear(f.cleaned, f.remote, f.remoteState) : f.cleaned, f.streams),
    tag,
    p.seasonEpisodeFormat,
    audioTag,
    p.team,
    {
      ...buildNamingOptions(p),
      codecFormat: codecTag as NamingOptions["codecFormat"],
      videoMode:   own.videoMode,
      videoCodec:  own.videoCodec,
      tmdb:        tmdbNamingOf(f.remote, f.remoteState, p.titleSource),
    },
    f.hdrFormat,
    templateExtrasOf({ streams: f.streams, output_ext: f.outputExt ?? ".mkv", filename: f.filename }, kind),
  );
}

/** Extension du fichier produit, d'après le conteneur choisi. */
export function outputExtOf(container: string | undefined): string {
  return container === "mp4" ? ".mp4" : ".mkv";
}

/** Un fichier dont le nom ne doit plus changer (encodage en cours ou terminé). */
export function isNameLocked(f: Pick<AppFile, "status">): boolean {
  return f.status === "encoding" || f.status === "done";
}
