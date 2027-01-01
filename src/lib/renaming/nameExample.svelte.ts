// nameExample.svelte.ts — exemple de la page Nommage › Nom de sortie, partagé par le bandeau, les cartes et les blocs :
// le fichier sélectionné quand il y en a un (calculé exactement comme dans la file), sinon une œuvre fictive du type choisi.
// Lire dans un `$derived` : les réglages de nommage sont réactifs.

import { encoder } from "#lib/stores/encoder.svelte";
import { fileMediaKind } from "#lib/fileTable/sortFilter";
import { exampleFile } from "#lib/exampleFile.svelte";
import { winningRule } from "#lib/stores/files/langTags";
import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
import {
  MEDIA_KIND_LABELS, buildOutputNameFromTemplate, computeVideoCodecTag, originalNameOf, type TemplateExtras,
} from "#lib/stores/naming";
import type { AppFile, CleanedName, MediaKind, NamingOptions, NamingTemplate } from "#lib/stores/types";

interface Mock { filename: string; cleaned: CleanedName; audioTag: string; tag: string; extras: TemplateExtras }

const MOCKS: Record<MediaKind, Mock> = {
  movie: {
    filename: "Inception.2010.IMAX.1080p.AMZN.BluRay.HDR10.mkv",
    cleaned: {
      title: "Inception", year: "2010", season_episode: "", edition: "IMAX",
      resolution: "1080P", source: "BluRay", hdr: "HDR10", provider: "AMZN",
      audio_tags: "", suggested: "",
    },
    tag: "MULTI",
    audioTag: "AAC",
    extras: { channels: "5.1", container: "MKV", kind: MEDIA_KIND_LABELS.movie },
  },
  series: {
    filename: "Severance.S02E03.2160p.ATVP.WEB-DL.DV.mkv",
    cleaned: {
      title: "Severance", year: "", season_episode: "S02E03", edition: "",
      resolution: "2160P", source: "WEB-DL", hdr: "DV", provider: "ATVP",
      audio_tags: "", suggested: "",
    },
    tag: "MULTI",
    audioTag: "EAC3",
    extras: { channels: "5.1", container: "MKV", kind: MEDIA_KIND_LABELS.series },
  },
  anime: {
    filename: "[NF] Jujutsu Kaisen - S03E01 [BluRay 1080p].mkv",
    cleaned: {
      title: "Jujutsu Kaisen", year: "", season_episode: "S03E01", edition: "",
      resolution: "1080P", source: "BluRay", hdr: "", provider: "NF",
      audio_tags: "", suggested: "",
    },
    tag: "VOSTFR",
    audioTag: "AAC",
    extras: { channels: "2.0", container: "MKV", kind: MEDIA_KIND_LABELS.anime },
  },
};

const kindOfFile = (f: AppFile): MediaKind => {
  const k = fileMediaKind(f);
  return k === "movie" || k === "animation_movie" ? "movie" : k === "anime" ? "anime" : "series";
};

const mockOptions = (): NamingOptions => ({
  resolutionCase:  encoder.resolutionCase,
  titleCase:       encoder.titleCase,
  codecFormat:     computeVideoCodecTag([], encoder.videoMode, encoder.codecFormat, encoder.videoCodec) as NamingOptions["codecFormat"],
  sourceCase:      encoder.sourceCase,
  yearFormat:      encoder.yearFormat,
  webSourceFormat: encoder.webSourceFormat,
  dcpSourceFormat: encoder.dcpSourceFormat,
  tagSeparator:    encoder.tagSeparator,
  providerCase:    encoder.providerCase,
  keepJapaneseVer: encoder.keepJapaneseVer,
  stripAccents:    encoder.stripAccents,
  bitDepthFormat:  encoder.bitDepthFormat,
  audioCodecStyle: encoder.audioCodecStyle,
  episodeFormat:   encoder.episodeFormat,
  videoMode:       encoder.videoMode,
  videoCodec:      encoder.videoCodec,
});

class NameExample {
  file = $derived(exampleFile.file);
  fileKind = $derived<MediaKind | null>(this.file ? kindOfFile(this.file) : null);
  /** Type dont on montre les blocs ; suit le fichier sélectionné, puis le choix de l'utilisateur. */
  kind = $state<MediaKind>("series");
  /** Les blocs affichés décrivent-ils le fichier sélectionné ? */
  ofFile = $derived(!!this.file && this.fileKind === this.kind);

  /** Se cale sur le type du fichier sélectionné. */
  follow() {
    if (this.fileKind) this.kind = this.fileKind;
  }

  /** Type du nom montré par le bandeau et les cartes : celui du fichier, sinon le type affiché. */
  nameKind = $derived<MediaKind>(this.fileKind ?? this.kind);
  sourceName = $derived(this.file ? this.file.filename : MOCKS[this.kind].filename);
  ext = $derived(this.file?.output_ext || ".mkv");
  /** Bloc demandé par une autre page (Banc d'essai) : la page « Nom de sortie » le choisit, puis l'oublie. */
  wanted = $state<{ block: string; kind: MediaKind } | null>(null);

  /** Ce qui a été lu pour les blocs affichés : le fichier choisi, sinon l'œuvre fictive de ce type. */
  read = $derived<{ name: string; cleaned: CleanedName; hdr: string }>(this.ofFile && this.file?.cleaned
    ? { name: this.file.filename, cleaned: this.file.cleaned, hdr: this.file.hdr_format ?? "" }
    : { name: MOCKS[this.kind].filename, cleaned: MOCKS[this.kind].cleaned, hdr: "" });
  /** Pistes gardées du fichier choisi, et règle de langue qui s'y applique (-1 : aucune). */
  langs = $derived(this.file ? encoder.langInputFor(this.file) : null);
  langRule = $derived(this.langs ? winningRule(this.langs, prefs.langTagMapping) : -1);

  /** Nom que donnent ces modèles pour l'exemple du bandeau. */
  nameWith(templates: NamingTemplate): string {
    return this.file ? encoder.nameWithTemplates(this.file, templates) : this.#mock(this.kind, templates[this.kind]);
  }

  /** Valeur d'un morceau de modèle pour les blocs affichés. */
  render(tpl: string): string {
    if (this.ofFile && this.file) return encoder.nameWithTemplates(this.file, { movie: tpl, series: tpl, anime: tpl });
    return this.#mock(this.kind, tpl);
  }

  #mock(kind: MediaKind, tpl: string): string {
    const m = MOCKS[kind];
    return buildOutputNameFromTemplate(tpl, m.cleaned, m.tag, encoder.seasonEpisodeFormat, m.audioTag, encoder.team, mockOptions(),
      undefined, { ...m.extras, original: originalNameOf(m.filename) });
  }

  /** Œuvre fictive de ce type : nom source, puis nom que donneraient ces modèles (assistant de premier lancement). */
  fiction(kind: MediaKind, templates: Readonly<NamingTemplate>): { source: string; name: string } {
    return { source: MOCKS[kind].filename, name: this.#mock(kind, templates[kind]) };
  }

  /** Titre (et épisode) de l'œuvre dont les blocs sont affichés. */
  get workLabel(): string {
    const c = this.ofFile && this.file?.cleaned ? this.file.cleaned : MOCKS[this.kind].cleaned;
    return `${c.title}${c.season_episode ? ` ${c.season_episode}` : ""}`;
  }
}

export const nameExample = new NameExample();
