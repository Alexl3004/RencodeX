<script lang="ts">
  import { Button, Field, Segmented, SettingGroup, SettingPage, SettingRow } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { recentTeams } from "#lib/stores/app/recentTeams.svelte";
  import { SEASON_EPISODE_FORMATS, EPISODE_ONLY_FORMATS } from "#lib/stores/naming";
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
    BitDepthFormat,
    AudioCodecStyle,
  } from "#lib/stores/types";
  import { RotateCcw, X } from "@lucide/svelte";

  let {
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
    stripAcc,
    bitDepthFmt,
    audioStyle,
    team,
  }: {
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
    /** Retirer les accents du nom final. */
    stripAcc: boolean;
    bitDepthFmt: BitDepthFormat;
    audioStyle: AudioCodecStyle;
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
    { id: "title_small", label: "Titre (petits mots)" },
  ];
  const SE_OPTIONS = SEASON_EPISODE_FORMATS.map((f) => ({ id: f.value, label: f.label }));
  const EP_OPTIONS = EPISODE_ONLY_FORMATS.map((f) => ({ id: f.value, label: f.label }));
  const YEAR_OPTIONS: { id: YearFormat; label: string }[] = [
    { id: "parentheses", label: "(2024)" },
    { id: "plain", label: "2024" },
    { id: "brackets", label: "[2024]" },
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
    { id: "-", label: "Tiret" },
  ];
  const ACCENT_OPTIONS = [
    { id: false, label: "Garder" },
    { id: true, label: "Retirer" },
  ];
  const BITDEPTH_OPTIONS: { id: BitDepthFormat; label: string }[] = [
    { id: "10bit", label: "10bit" },
    { id: "10-bit", label: "10-bit" },
    { id: "10Bit", label: "10Bit" },
  ];
  const AUDIO_STYLE_OPTIONS: { id: AudioCodecStyle; label: string }[] = [
    { id: "codec", label: "AC3 · EAC3" },
    { id: "dolby", label: "DD · DDP" },
  ];
</script>

<!-- Page à navigation : une section à la fois. L'aperçu est le bandeau commun du Nommage (en-tête de la fenêtre). -->
<SettingPage title="Mise en forme" nav="anchors">
  <SettingGroup title="Titre et numérotation">
    <SettingRow title="Titre" description="« Titre (petits mots) » laisse de, la, of, the… en minuscules.">
      <Segmented options={TITLE_CASE_OPTIONS} value={titleCase} onchange={(v) => encoder.setTitleCase(v)} label="Titre" />
    </SettingRow>
    <SettingRow title="Saison / épisode">
      <Segmented options={SE_OPTIONS} value={seFormat} onchange={(v) => encoder.setSeasonEpisodeFormat(v)} label="Saison / épisode" />
    </SettingRow>
    <SettingRow title="Épisode sans saison" description="Quand aucune saison n'est trouvée (« One Piece EP1180 »).">
      <Segmented options={EP_OPTIONS} value={epFormat} onchange={(v) => encoder.setEpisodeFormat(v)} label="Épisode sans saison" />
    </SettingRow>
    <SettingRow title="Année (films)">
      <Segmented options={YEAR_OPTIONS} value={yearFormat} onchange={(v) => encoder.setYearFormat(v)} label="Année (films)" />
    </SettingRow>
    <SettingRow title="(Japanese ver.)" description="Mention gardée ou retirée du titre.">
      <Segmented options={JAP_OPTIONS} value={japVer} onchange={(v) => encoder.setKeepJapaneseVer(v)} label="(Japanese ver.)" />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Qualité">
    <SettingRow title="Résolution" description="Casse du « p » : 1080P ou 1080p.">
      <Segmented options={RES_OPTIONS} value={resCase} onchange={(v) => encoder.setResolutionCase(v)} label="Résolution" />
    </SettingRow>
    <SettingRow title="Codec vidéo">
      <Segmented options={CODEC_OPTIONS} value={codecFmt} onchange={(v) => encoder.setCodecFormat(v)} label="Codec vidéo" />
    </SettingRow>
    <SettingRow title="Profondeur" description="Ajoutée aux encodages 10 bits.">
      <Segmented options={BITDEPTH_OPTIONS} value={bitDepthFmt} onchange={(v) => encoder.setBitDepthFormat(v)} label="Profondeur" />
    </SettingRow>
    <SettingRow title="Codec audio Dolby" description="AC3 / EAC3, ou DD / DDP. Les autres codecs ne changent pas.">
      <Segmented options={AUDIO_STYLE_OPTIONS} value={audioStyle} onchange={(v) => encoder.setAudioCodecStyle(v)} label="Codec audio Dolby" />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Source et provider">
    <SettingRow title="Source WEB" description="WEB-DL, WEBRip et WEB (pas les sources personnalisées).">
      <Segmented options={WEB_OPTIONS} value={webSourceFmt} onchange={(v) => encoder.setWebSourceFormat(v)} label="Source WEB" />
    </SettingRow>
    <SettingRow title="Autres sources" description="BluRay, Remux, HDTV… et sources personnalisées.">
      <Segmented options={SOURCE_OPTIONS} value={sourceCase} onchange={(v) => encoder.setSourceCase(v)} label="Autres sources" />
    </SettingRow>
    <SettingRow title="Provider">
      <Segmented options={PROVIDER_OPTIONS} value={provCase} onchange={(v) => encoder.setProviderCase(v)} label="Provider" />
    </SettingRow>
  </SettingGroup>

  <!-- Assemblage : séparateur, accents et team (le tag team se place dans Structure du nom). -->
  <SettingGroup title="Assemblage">
    <SettingRow title="Séparateur">
      <Segmented options={SEP_OPTIONS} value={tagSep} onchange={(v) => encoder.setTagSeparator(v)} label="Séparateur" />
    </SettingRow>
    <SettingRow title="Accents" description="Pokémon → Pokemon, œ → oe, pour les lecteurs qui les gèrent mal.">
      <Segmented options={ACCENT_OPTIONS} value={stripAcc} onchange={(v) => encoder.setStripAccents(v)} label="Accents" />
    </SettingRow>
    <SettingRow title="Nom de la team" description="Repris tel quel ; vide, le tag team est retiré du nom." for="team-input">
      <Field
        mono
        class="w-64"
        id="team-input"
        value={team}
        oninput={(e: Event) => encoder.setTeam((e.target as HTMLInputElement).value)}
        onchange={(e: Event) => recentTeams.remember((e.target as HTMLInputElement).value)}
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
          onclick={() => { recentTeams.remember(team); encoder.setTeam(""); }}
        >
          <X class="ico-sm" />
        </Button>
      {/if}
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Réinitialisation">
    <SettingRow title="Valeurs par défaut" description="Casse et formats de cette page ; le nom de la team est conservé.">
      <Button onclick={() => encoder.resetFormatOptions()}><RotateCcw class="ico" /> Réinitialiser la mise en forme</Button>
    </SettingRow>
  </SettingGroup>
</SettingPage>

