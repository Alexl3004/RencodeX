<script lang="ts">
  import { Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, TabView } from "$components/base";
  import { WINDOW_TABS } from "$lib/ui/windowTabs";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { SEASON_EPISODE_FORMATS, EPISODE_ONLY_FORMATS } from "$lib/stores/naming";
  import type {
    TitleCaseMode,
    ResolutionCase,
    CodecFormat,
    SourceCase,
    WebSourceFormat,
    TagSeparator,
    ProviderCase,
    YearFormat,
    SeasonEpisodeFormat,
    EpisodeOnlyFormat,
  } from "$lib/stores/types";
  import { RotateCcw, X } from "@lucide/svelte";

  let {
    previewSeries,
    previewMovie,
    resCase,
    titleCase,
    codecFmt,
    sourceCase,
    yearFormat,
    webSourceFmt,
    tagSep,
    provCase,
    seFormat,
    epFormat,
    japVer,
    team,
  }: {
    previewSeries: string;
    previewMovie: string;
    resCase: ResolutionCase;
    titleCase: TitleCaseMode;
    codecFmt: CodecFormat;
    sourceCase: SourceCase;
    yearFormat: YearFormat;
    webSourceFmt: WebSourceFormat;
    tagSep: TagSeparator;
    provCase: ProviderCase;
    seFormat: SeasonEpisodeFormat;
    epFormat: EpisodeOnlyFormat;
    japVer: boolean;
    /** Nom de la team (ex-onglet Groupe), édité dans le groupe « Team » de cette page. */
    team: string;
  } = $props();

  const RES_OPTIONS: { id: ResolutionCase; label: string }[] = [
    { id: "upper", label: "1080P" },
    { id: "lower", label: "1080p" },
  ];
  const TITLE_CASE_OPTIONS: { id: TitleCaseMode; label: string }[] = [
    { id: "original", label: "Original" },
    { id: "upper", label: "MAJUSCULES" },
    { id: "lower", label: "minuscules" },
    { id: "title", label: "Titre" },
  ];
  const SE_OPTIONS = SEASON_EPISODE_FORMATS.map((f) => ({ id: f.value, label: f.label }));
  const EP_OPTIONS = EPISODE_ONLY_FORMATS.map((f) => ({ id: f.value, label: f.label }));
  const YEAR_OPTIONS: { id: YearFormat; label: string }[] = [
    { id: "parentheses", label: "(2024)" },
    { id: "plain", label: "2024" },
  ];
  const JAP_OPTIONS = [
    { id: true, label: "Inclure" },
    { id: false, label: "Exclure" },
  ];
  const CODEC_OPTIONS: { id: CodecFormat; label: string }[] = [
    { id: "H265", label: "H265" },
    { id: "H.265", label: "H.265" },
    { id: "HEVC", label: "HEVC" },
  ];
  const SOURCE_OPTIONS: { id: SourceCase; label: string }[] = [
    { id: "original", label: "BluRay" },
    { id: "upper", label: "BLURAY" },
    { id: "lower", label: "bluray" },
  ];
  const WEB_OPTIONS: { id: WebSourceFormat; label: string }[] = [
    { id: "WEB-DL", label: "WEB-DL" },
    { id: "WEBDL", label: "WEBDL" },
    { id: "Web-DL", label: "Web-DL" },
  ];
  const PROVIDER_OPTIONS: { id: ProviderCase; label: string }[] = [
    { id: "upper", label: "AMZN" },
    { id: "lower", label: "amzn" },
    { id: "hidden", label: "Masqué" },
  ];
  const SEP_OPTIONS: { id: TagSeparator; label: string }[] = [
    { id: " ", label: "Espace" },
    { id: ".", label: "Point" },
    { id: "_", label: "Underscore" },
  ];
</script>

{#snippet tabFormat()}
  <SettingGroup title="Numérotation et titre">
    <SettingRow title="Titre" description="Casse appliquée au titre de l'œuvre.">
      <Segmented options={TITLE_CASE_OPTIONS} value={titleCase} onchange={(v) => encoder.setTitleCase(v)} label="Titre" />
    </SettingRow>
    <SettingRow title="S/E format" description="Numérotation des saisons et épisodes.">
      <Segmented options={SE_OPTIONS} value={seFormat} onchange={(v) => encoder.setSeasonEpisodeFormat(v)} label="S/E format" />
    </SettingRow>
    <SettingRow
      title="Épisode sans saison"
      description="Utilisé quand aucune saison n'est détectée dans le nom source (ex : « One Piece EP1180 »). N'affecte jamais un fichier dont une saison a été reconnue."
    >
      <Segmented options={EP_OPTIONS} value={epFormat} onchange={(v) => encoder.setEpisodeFormat(v)} label="Épisode sans saison" />
    </SettingRow>
    <SettingRow title="Année (films)" description="Présentation de l'année dans le nom des films.">
      <Segmented options={YEAR_OPTIONS} value={yearFormat} onchange={(v) => encoder.setYearFormat(v)} label="Année (films)" />
    </SettingRow>
    <SettingRow title="(Japanese ver.)" description="Garder ou retirer la mention « (Japanese ver.) » du titre.">
      <Segmented options={JAP_OPTIONS} value={japVer} onchange={(v) => encoder.setKeepJapaneseVer(v)} label="(Japanese ver.)" />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Assemblage">
    <SettingRow title="Séparateur" description="Caractère placé entre les tags du nom de fichier.">
      <Segmented options={SEP_OPTIONS} value={tagSep} onchange={(v) => encoder.setTagSeparator(v)} label="Séparateur" />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Réinitialisation">
    <SettingRow title="Valeurs par défaut" description="Remet la casse et les formats de cette page à leur état d'origine (le nom de la team n'est pas touché).">
      <Button onclick={() => encoder.resetFormatOptions()}><RotateCcw class="ico" /> Réinitialiser Format et Qualité</Button>
    </SettingRow>
  </SettingGroup>
{/snippet}

{#snippet tabQuality()}
  <SettingGroup title="Qualité et source">
    <SettingRow title="Résolution" description="Casse du « p » dans 1080p, 2160p…">
      <Segmented options={RES_OPTIONS} value={resCase} onchange={(v) => encoder.setResolutionCase(v)} label="Résolution" />
    </SettingRow>
    <SettingRow title="Codec vidéo" description="Libellé du codec dans le nom.">
      <Segmented options={CODEC_OPTIONS} value={codecFmt} onchange={(v) => encoder.setCodecFormat(v)} label="Codec vidéo" />
    </SettingRow>
    <SettingRow
      title="Autres sources"
      description="Casse appliquée à toutes les sources hors WEB : BluRay, Remux, HDTV… et sources personnalisées."
    >
      <Segmented options={SOURCE_OPTIONS} value={sourceCase} onchange={(v) => encoder.setSourceCase(v)} label="Autres sources" />
    </SettingRow>
    <SettingRow
      title="Source WEB"
      description="Format des sources WEB-DL, WEBRip et WEB. Les sources personnalisées (ex : WEB-HR) ne sont pas concernées."
    >
      <Segmented options={WEB_OPTIONS} value={webSourceFmt} onchange={(v) => encoder.setWebSourceFormat(v)} label="Source WEB" />
    </SettingRow>
    <SettingRow title="Provider" description="Plateforme d'origine (Amazon, Netflix…).">
      <Segmented options={PROVIDER_OPTIONS} value={provCase} onchange={(v) => encoder.setProviderCase(v)} label="Provider" />
    </SettingRow>
  </SettingGroup>
{/snippet}

{#snippet tabTeam()}
  <!-- Team (ex-onglet Groupe) : valeur saisie, pas un format → hors de « Réinitialisation ». -->
  <SettingGroup
    title="Team"
    description="Tag inséré dans le nom de fichier, à la position définie dans Template (ordre des tags, ou bloc {'{team}'} du template). Laissez vide pour l'exclure."
  >
    <SettingRow title="Nom de la team" description="Insensible à la casse, repris tel quel dans le nom." for="team-input">
      <Field
        mono
        class="w-64"
        id="team-input"
        value={team}
        oninput={(e: Event) => encoder.setTeam((e.target as HTMLInputElement).value)}
        placeholder="ex : SubsPlease, Erai-raws…"
        autocomplete="off"
        spellcheck="false"
      />
      {#if team}
        <Button
          variant="ghost"
          size="sm"
          aria-label="Effacer le nom de la team"
          title="Effacer"
          onclick={() => encoder.setTeam("")}
        >
          <X class="ico-sm" />
        </Button>
      {/if}
      {#snippet below()}
        {#if !team}
          <Note>Aucune team définie : le tag est ignoré même s'il est activé dans l'ordre. L'aperçu ci-dessus montre l'effet dès qu'un nom est saisi.</Note>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingGroup>
{/snippet}

<SettingPage
  title="Format"
  description="Personnalisez la casse et le format de chaque composant du nom de fichier."
>
  <SettingGroup title="Aperçu en direct" description="Nom généré avec les réglages ci-dessous." padded>
    <div class="fp-rows">
      <div class="fp-row">
        <span class="fp-label">Série</span>
        <span class="fp-name font-mono">{previewSeries}</span>
      </div>
      <div class="fp-row">
        <span class="fp-label">Film</span>
        <span class="fp-name font-mono">{previewMovie}</span>
      </div>
    </div>
  </SettingGroup>

  <!-- Aperçu en direct : AU-DESSUS des onglets, visible quel que soit l'onglet (la note de « Team » le désigne : « l'aperçu ci-dessus »).
     Réinitialisation : dans « Format » — elle remet casse et formats (Format + Qualité et source), pas le nom de la team. -->
  <TabView
    label="Sections du format"
    tabs={[
      { ...WINDOW_TABS["renaming-format-team"][0], content: tabFormat },
      { ...WINDOW_TABS["renaming-format-team"][1], content: tabQuality },
      { ...WINDOW_TABS["renaming-format-team"][2], content: tabTeam },
    ]}
  />
</SettingPage>

<style>
  .fp-rows { display: flex; flex-direction: column; gap: var(--sp-3); }
  .fp-row {
    display: flex;
    align-items: baseline;
    gap: var(--sp-5);
    padding: var(--sp-3) var(--sp-5);
    border-radius: var(--r-ctl);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
  }
  .fp-label { flex-shrink: 0; width: 40px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .fp-name { font-size: var(--fs-sm); color: var(--color-text); word-break: break-all; }
</style>
