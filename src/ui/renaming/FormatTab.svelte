<script lang="ts">
  import { Button, Field, Select, SettingColumn, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { fromSegments, type SelectOption } from "#lib/ui/selectModel";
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
  const TITLE_CASE_OPTIONS: { id: TitleCaseMode; label: string; hint?: string }[] = [
    { id: "original", label: "Original" },
    { id: "upper", label: "MAJUSCULES" },
    { id: "lower", label: "minuscules" },
    { id: "title", label: "Titre" },
    { id: "title_small", label: "Titre (petits mots)", hint: "de, la, of… en minuscules" },
  ];
  const SE_OPTIONS = SEASON_EPISODE_FORMATS.map((f) => ({ id: f.value, label: f.label }));
  const EP_OPTIONS = EPISODE_ONLY_FORMATS.map((f) => ({ id: f.value, label: f.label }));
  const YEAR_OPTIONS: { id: YearFormat; label: string }[] = [
    { id: "parentheses", label: "(2024)" },
    { id: "plain", label: "2024" },
    { id: "brackets", label: "[2024]" },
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
  const PROVIDER_OPTIONS: { id: ProviderCase; label: string; hint?: string }[] = [
    { id: "original", label: "Original", hint: "tel que détecté" },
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

<!-- Page compacte, sans défilement : deux colonnes de réglages « libellé — liste ». Les explications sont dans
     l'infobulle de chaque liste. L'aperçu est le bandeau commun du Nommage (en-tête de la fenêtre). -->
<SettingPage title="Mise en forme" fit cols={2}>
  <SettingColumn>
    <SettingGroup title="Titre et numérotation">
      {@render pick("Titre", fromSegments(TITLE_CASE_OPTIONS), titleCase, (v) => encoder.setTitleCase(v), "Casse du titre de l'œuvre")}
      {@render pick("Saison / épisode", fromSegments(SE_OPTIONS), seFormat, (v) => encoder.setSeasonEpisodeFormat(v))}
      {@render pick("Épisode sans saison", fromSegments(EP_OPTIONS), epFormat, (v) => encoder.setEpisodeFormat(v), "Quand aucune saison n'est trouvée (« One Piece EP1180 »)")}
      {@render pick("Année (films)", fromSegments(YEAR_OPTIONS), yearFormat, (v) => encoder.setYearFormat(v))}
      <SettingRow title="Garder « (Japanese ver.) »">
        <Switch checked={japVer} onchange={(v) => encoder.setKeepJapaneseVer(v)} label="Garder la mention (Japanese ver.) dans le titre" />
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="Qualité">
      {@render pick("Résolution", fromSegments(RES_OPTIONS), resCase, (v) => encoder.setResolutionCase(v), "Casse du « p » : 1080P ou 1080p")}
      {@render pick("Codec vidéo", fromSegments(CODEC_OPTIONS), codecFmt, (v) => encoder.setCodecFormat(v))}
      {@render pick("Profondeur", fromSegments(BITDEPTH_OPTIONS), bitDepthFmt, (v) => encoder.setBitDepthFormat(v), "Ajoutée aux encodages 10 bits")}
      {@render pick("Codec audio Dolby", fromSegments(AUDIO_STYLE_OPTIONS), audioStyle, (v) => encoder.setAudioCodecStyle(v), "AC3 / EAC3, ou DD / DDP. Les autres codecs ne changent pas")}
    </SettingGroup>
  </SettingColumn>

  <SettingColumn>
    <SettingGroup title="Source et provider">
      {@render pick("Source WEB", fromSegments(WEB_OPTIONS), webSourceFmt, (v) => encoder.setWebSourceFormat(v), "WEB-DL, WEBRip et WEB (pas les sources personnalisées)")}
      {@render pick("Autres sources", fromSegments(SOURCE_OPTIONS), sourceCase, (v) => encoder.setSourceCase(v), "BluRay, Remux, HDTV… et sources personnalisées")}
      {@render pick("Provider", fromSegments(PROVIDER_OPTIONS), provCase, (v) => encoder.setProviderCase(v))}
    </SettingGroup>

    <!-- Assemblage : séparateur, accents et team (le tag team se place dans Structure du nom). -->
    <SettingGroup title="Assemblage">
      {@render pick("Séparateur", fromSegments(SEP_OPTIONS), tagSep, (v) => encoder.setTagSeparator(v), "Entre les tags du nom")}
      <SettingRow title="Retirer les accents">
        <Switch checked={stripAcc} onchange={(v) => encoder.setStripAccents(v)} label="Retirer les accents (Pokémon → Pokemon, œ → oe)" />
      </SettingRow>
      <SettingRow title="Nom de la team" for="team-input">
        <span class="fmt-team">
          <Field
            mono
            size="sm"
            class="w-48"
            id="team-input"
            value={team}
            title="Repris tel quel ; vide, le tag team est retiré du nom"
            oninput={(e: Event) => encoder.setTeam((e.target as HTMLInputElement).value)}
            onchange={(e: Event) => recentTeams.remember((e.target as HTMLInputElement).value)}
            placeholder="ex : SubsPlease"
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
        </span>
      </SettingRow>
    </SettingGroup>

    <SettingGroup title="Réinitialisation">
      <SettingRow title="Valeurs par défaut">
        <Button size="sm" title="Casse et formats de cette page ; le nom de la team est conservé" onclick={() => encoder.resetFormatOptions()}>
          <RotateCcw class="ico-sm" /> Réinitialiser
        </Button>
      </SettingRow>
    </SettingGroup>
  </SettingColumn>
</SettingPage>

{#snippet pick<V>(title: string, options: SelectOption<V>[], value: V, onchange: (v: V) => void, tip?: string)}
  <SettingRow {title}>
    <Select size="sm" class="w-48" {options} {value} {onchange} aria-label={title} title={tip} />
  </SettingRow>
{/snippet}

<style>
  .fmt-team { display: inline-flex; align-items: center; gap: var(--sp-2); }
</style>
