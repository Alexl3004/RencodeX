<!--
  NameFormatPanel — bas de la page Nommage › Nom de sortie. À gauche, les réglages de mise en forme rangés par bloc, dans
  l'ordre du nom (la ligne du bloc sélectionné au-dessus est mise en avant) ; à droite, ce qui ne dépend d'aucun bloc.
  Remplace l'ancienne page « Mise en forme ». Aucune logique : chaque réglage lit et écrit le store `encoder`.
-->
<script lang="ts">
  import { Button, Field, Segmented, Select, Switch } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { RotateCcw } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { recentTeams } from "#lib/stores/app/recentTeams.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { GLOBAL_OPTIONS, blockRows, type BlockOption, type OptionId } from "#lib/renaming/blockSettingsModel";
  import type {
    AudioCodecStyle, BitDepthFormat, CodecFormat, EpisodeOnlyFormat, ProviderCase, ResolutionCase, SeasonEpisodeFormat,
    SourceCase, TagSeparator, TitleCaseMode, TitleSource, WebSourceFormat, YearFormat,
  } from "#lib/stores/types";

  let {
    inName,
    values,
    selected,
  }: {
    /** Identifiants des blocs du nom, dans l'ordre. */
    inName: readonly string[];
    /** Valeur d'exemple de chaque bloc (vide = vide pour cet exemple). */
    values: Readonly<Record<string, string>>;
    selected: string | null;
  } = $props();

  const rows = $derived(blockRows(inName));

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

  const sample = (id: string, inNameRow: boolean) => (inNameRow ? values[id] || "vide pour cet exemple" : `{${id}}`);
</script>

{#snippet option(o: BlockOption)}
  <span class="nf-op">
    <span class="nf-op-label">{o.label}</span>
    {#if o.kind === "segmented"}
      <Segmented compact options={o.choices} value={read(o.id) as string} label={o.label} onchange={(v) => write(o.id, v)} />
    {:else if o.kind === "select"}
      <Select size="sm" class="w-48" options={fromSegments(o.choices)} value={read(o.id) as string} aria-label={o.label} onchange={(v) => write(o.id, v as string)} />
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
  </span>
{/snippet}

<div class="nf">
  <section class="nf-blocks" aria-labelledby="nf-blocks-title">
    <header class="nf-head">
      <h3 id="nf-blocks-title" class="nf-title">Réglages des blocs</h3>
      <p class="nf-desc">Dans l'ordre du nom. Cliquer un bloc au-dessus met sa ligne en avant.</p>
    </header>
    <div class="nf-table" role="list">
      {#each rows as r, i (r.def.id)}
        {#if !r.inName && (i === 0 || rows[i - 1].inName)}
          <div class="nf-group">Absents de ce gabarit</div>
        {/if}
        <div
          class="nf-row"
          class:nf-row--on={selected === r.def.id}
          class:nf-row--off={!r.inName}
          role="listitem"
          data-block={r.def.id}
        >
          <span class="nf-name">
            <span class="nf-label">{r.def.label}</span>
            <span class={["nf-sample", sample(r.def.id, r.inName).startsWith("{") && "font-mono"]}>{sample(r.def.id, r.inName)}</span>
          </span>
          <span class="nf-ops">
            {#each r.options as o (o.id)}{@render option(o)}{/each}
            {#if r.def.link}
              {@const link = r.def.link}
              <span class="nf-op">
                <span class="nf-op-label">{link.label}</span>
                <Button size="sm" onclick={() => void windows.open({ id: link.window })}>Ouvrir Langues</Button>
              </span>
            {/if}
            {#if r.options.length === 0 && !r.def.link}
              <span class="nf-info">{r.def.description}</span>
            {:else if selected === r.def.id}
              <span class="nf-info">{r.def.description}</span>
            {/if}
          </span>
        </div>
      {/each}
    </div>
  </section>

  <section class="nf-global" aria-labelledby="nf-global-title">
    <header class="nf-head">
      <h3 id="nf-global-title" class="nf-title">Partout dans le nom</h3>
      <p class="nf-desc">S'applique à tous les blocs et à tous les gabarits.</p>
    </header>
    {#each GLOBAL_OPTIONS as o (o.id)}
      <div class="nf-grow">
        <span class="nf-name">
          <span class="nf-label">{o.label}</span>
          {#if o.kind === "switch" && o.hint}<span class="nf-hint">{o.hint}</span>{/if}
        </span>
        {#if o.kind === "select"}
          <Select size="sm" class="w-48" options={fromSegments(o.choices)} value={read(o.id) as string} aria-label={o.label} onchange={(v) => write(o.id, v as string)} />
        {:else if o.kind === "switch"}
          <Switch checked={read(o.id) as boolean} label={o.label} onchange={(v) => write(o.id, v)} />
        {/if}
      </div>
    {/each}
    <div class="nf-foot">
      <Button size="sm" title="Casse et formats de tous les blocs ; le nom de la team est conservé" onclick={() => encoder.resetFormatOptions()}>
        <RotateCcw class="ico-sm" /> Réinitialiser la mise en forme
      </Button>
    </div>
  </section>
</div>

<style>
  /* Direction B : deux cartes (réglages des blocs | partout dans le nom) ; une colonne si la fenêtre est étroite. */
  .nf { display: grid; grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); align-items: stretch; gap: var(--sp-5); }
  @media (max-width: 1100px) { .nf { grid-template-columns: minmax(0, 1fr); } }
  .nf-blocks, .nf-global {
    min-width: 0; overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .nf-global { padding: 0 var(--sp-5) var(--sp-5); }
  .nf-head { padding: var(--sp-5) var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .nf-global > .nf-head { margin: 0 calc(-1 * var(--sp-5)); }
  .nf-title { margin: 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .nf-desc { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  .nf-table { display: flex; flex-direction: column; }
  .nf-row {
    display: grid; grid-template-columns: 168px minmax(0, 1fr); align-items: center; gap: var(--sp-5);
    min-height: var(--ctl-h-lg); padding: var(--sp-2) var(--sp-5);
  }
  .nf-row + .nf-row { border-top: 1px solid var(--row-line); }
  .nf-row:hover { background: var(--row-hover); }
  .nf-row--on { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .nf-row--on:hover { background: var(--row-selected); }
  .nf-row--off .nf-label { font-weight: 400; color: var(--color-subtext); }
  .nf-group { padding: var(--sp-5) var(--sp-5) var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }

  .nf-name { display: flex; flex-direction: column; min-width: 0; }
  .nf-label { font-size: var(--fs-body-lg); font-weight: 400; color: var(--color-text); }
  .nf-sample, .nf-hint { font-size: var(--fs-xs); color: var(--color-subtext2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* Exemple en police normale (comme l'aperçu du nom) ; seul un jeton {…} se lit comme du code. */

  .nf-ops { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-6); min-width: 0; }
  .nf-op { display: inline-flex; align-items: center; gap: var(--sp-4); }
  .nf-op-label { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .nf-info { font-size: var(--fs-xs); color: var(--color-subtext); }

  .nf-grow {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--sp-5);
    min-height: var(--ctl-h-lg); padding: var(--sp-2) 0; border-bottom: 1px solid var(--row-line);
  }
  .nf-foot { margin-top: var(--sp-5); }
</style>
