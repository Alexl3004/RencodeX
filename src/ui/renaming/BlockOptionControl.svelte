<!--
  BlockOptionControl — un réglage d'écriture d'un bloc du nom (libellé + contrôle), relié au store `encoder`.
  Utilisé sous le bloc choisi (TemplateEditor), dans le tableau de tous les blocs et sous le nom.
-->
<script lang="ts">
  import { Field, Segmented, Select, Switch } from "#components/base";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { fromSegments } from "#lib/ui/selectModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { recentTeams } from "#lib/stores/app/recentTeams.svelte";
  import type { BlockOption, OptionId } from "#lib/renaming/blockSettingsModel";
  import type {
    AudioCodecStyle, BitDepthFormat, CodecFormat, EpisodeOnlyFormat, ProviderCase, ResolutionCase, SeasonEpisodeFormat,
    SourceCase, TagSeparator, TitleCaseMode, TitleSource, WebSourceFormat, DcpSourceFormat, YearFormat,
  } from "#lib/stores/types";

  let { option: o, scope }: {
    option: BlockOption;
    /** Où le réglage s'applique : l'affiche alors en ligne de panneau (<ServiceRow>), sinon libellé collé au contrôle. */
    scope?: string;
  } = $props();

  // Un réglage = un getter + un setter du store. Les valeurs sont des chaînes (identifiants des choix) ou des booléens.
  function read(id: OptionId): string | boolean {
    switch (id) {
      case "titleCase": return encoder.titleCase;
      case "titleSource": return encoder.titleSource;
      case "yearFormat": return encoder.yearFormat;
      case "tmdbYearFallback": return encoder.tmdbYearFallback;
      case "seasonEpisodeFormat": return encoder.seasonEpisodeFormat;
      case "episodeFormat": return encoder.episodeFormat;
      case "resolutionCase": return encoder.resolutionCase;
      case "providerCase": return encoder.providerCase;
      case "webSourceFormat": return encoder.webSourceFormat;
      case "dcpSourceFormat": return encoder.dcpSourceFormat;
      case "sourceCase": return encoder.sourceCase;
      case "codecFormat": return encoder.codecFormat;
      case "bitDepthFormat": return encoder.bitDepthFormat;
      case "audioCodecStyle": return encoder.audioCodecStyle;
      case "team": return encoder.team;
      case "keepJapaneseVer": return encoder.keepJapaneseVer;
      case "tmdbIdInName": return encoder.tmdbIdInName;
      case "tagSeparator": return encoder.tagSeparator;
      case "stripAccents": return encoder.stripAccents;
    }
  }

  function write(id: OptionId, v: string | boolean) {
    switch (id) {
      case "titleCase": return encoder.setTitleCase(v as TitleCaseMode);
      case "titleSource": return encoder.setTitleSource(v as TitleSource);
      case "yearFormat": return encoder.setYearFormat(v as YearFormat);
      case "tmdbYearFallback": return encoder.setTmdbYearFallback(v as boolean);
      case "seasonEpisodeFormat": return encoder.setSeasonEpisodeFormat(v as SeasonEpisodeFormat);
      case "episodeFormat": return encoder.setEpisodeFormat(v as EpisodeOnlyFormat);
      case "resolutionCase": return encoder.setResolutionCase(v as ResolutionCase);
      case "providerCase": return encoder.setProviderCase(v as ProviderCase);
      case "webSourceFormat": return encoder.setWebSourceFormat(v as WebSourceFormat);
      case "dcpSourceFormat": return encoder.setDcpSourceFormat(v as DcpSourceFormat);
      case "sourceCase": return encoder.setSourceCase(v as SourceCase);
      case "codecFormat": return encoder.setCodecFormat(v as CodecFormat);
      case "bitDepthFormat": return encoder.setBitDepthFormat(v as BitDepthFormat);
      case "audioCodecStyle": return encoder.setAudioCodecStyle(v as AudioCodecStyle);
      case "team": return encoder.setTeam(v as string);
      case "keepJapaneseVer": return encoder.setKeepJapaneseVer(v as boolean);
      case "tmdbIdInName": return encoder.setTmdbIdInName(v as boolean);
      case "tagSeparator": return encoder.setTagSeparator(v as TagSeparator);
      case "stripAccents": return encoder.setStripAccents(v as boolean);
    }
  }
</script>

{#snippet control()}
  {#if o.kind === "segmented"}
    <Segmented compact options={o.choices} value={read(o.id) as string} label={o.label} onchange={(v) => write(o.id, v)} />
  {:else if o.kind === "select"}
    <Select size="sm" class="w-40" options={fromSegments(o.choices)} value={read(o.id) as string} aria-label={o.label} onchange={(v) => write(o.id, v as string)} />
  {:else if o.kind === "switch"}
    <Switch checked={read(o.id) as boolean} label={o.hint ? `${o.label} : ${o.hint}` : o.label} onchange={(v) => write(o.id, v)} />
  {:else}
    <Field
      size="sm"
      mono
      class="w-48"
      value={read(o.id) as string}
      aria-label={o.label}
      placeholder={o.placeholder}
      autocomplete="off"
      spellcheck="false"
      oninput={(e: Event) => write(o.id, (e.target as HTMLInputElement).value)}
      onchange={(e: Event) => { if (o.id === "team") recentTeams.remember((e.target as HTMLInputElement).value); }}
    />
  {/if}
{/snippet}

{#if scope}
  <ServiceRow label={o.label} detail={o.kind === "switch" && o.hint ? `${o.hint}. ${scope}` : scope} wrap>{@render control()}</ServiceRow>
{:else}
  <span class="op" title={o.kind === "switch" ? o.hint : undefined}><span class="op-label">{o.label}</span>{@render control()}</span>
{/if}

<style>
  .op { display: inline-flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .op-label { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
</style>
