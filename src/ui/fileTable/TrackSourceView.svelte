<script lang="ts">
  // Onglet « Avant » du panneau de pistes : le fichier tel qu'il a été importé.
  // Lecture seule — aucune règle, aucune correction ni aucun préréglage n'y apparaît
  // (c'est le rôle de l'onglet « Après »). Les langues et titres sont ceux de la source.
  import { langName } from "$lib/stores/naming";
  import type { AppFile, StreamInfo } from "$lib/stores/types";
  import { ATTR_FLAGS, sourceFlags } from "$lib/stores/encoding/trackEdits";
  import { sourceOverview, sourceStreamSummary } from "$lib/stores/encoding/trackViews";
  import { Film, Headphones, MessageSquare } from "@lucide/svelte";

  let { file }: { file: AppFile } = $props();

  let overview = $derived(sourceOverview(file));
  /** Toutes les pistes, dans l'ordre d'origine du fichier. */
  let streams = $derived(
    file.streams.filter((s) => s.codec_type === "video" || s.codec_type === "audio" || s.codec_type === "subtitle"),
  );

  const extraOf = (s: StreamInfo) => file.stream_extras?.find((x) => x.index === s.index);
  const kindLabel = (t: string) => (t === "video" ? "Vidéo" : t === "audio" ? "Audio" : "Sous-titres");
  function nameOf(s: StreamInfo): string {
    return s.codec_type === "video" ? "Vidéo" : langName(s.language);
  }
</script>

<div class="src" aria-label="Fichier source — {file.filename}">
  {#if file.streams.length === 0}
    <p class="note">
      {file.status === "pending" || file.status === "analysing"
        ? "Analyse du fichier en cours…"
        : "Aucune information disponible pour ce fichier."}
    </p>
  {:else}
    {#if overview.length > 0}
      <dl class="overview">
        {#each overview as d (d.label)}
          <div class="ov-item">
            <dt>{d.label}</dt>
            <dd title={d.value}>{d.value}</dd>
          </div>
        {/each}
      </dl>
    {/if}

    <ul class="list" aria-label="Pistes du fichier source">
      {#each streams as s (s.index)}
        {@const flags = sourceFlags(file.stream_extras, s.index)}
        <li class="row">
          <span class="kind-ico" title="{kindLabel(s.codec_type)} #{s.index}">
            {#if s.codec_type === "video"}<Film class="w-3.5 h-3.5" />
            {:else if s.codec_type === "audio"}<Headphones class="w-3.5 h-3.5" />
            {:else}<MessageSquare class="w-3.5 h-3.5" />{/if}
          </span>
          <span class="lang">{nameOf(s)}</span>
          <span class="idx">#{s.index}</span>
          <span class="tech" title={sourceStreamSummary(s, extraOf(s))}>{sourceStreamSummary(s, extraOf(s))}</span>
          <span class="title" class:title--empty={!s.title} title={s.title ?? ""}>{s.title || "Sans titre"}</span>
          <span class="flags">
            {#if flags.default}<span class="badge">Défaut</span>{/if}
            {#if flags.forced}<span class="badge">Forcé</span>{/if}
            {#each ATTR_FLAGS.filter((a) => extraOf(s)?.[a.source]) as a (a.field)}
              <span class="badge" title={a.label}>{a.short}</span>
            {/each}
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  /* Onglet « Avant » : mêmes lignes plates que l'onglet « Après » (28 px, 12 px, chiffres tabulaires, badges globaux). */
  .src {
    display: flex; flex-direction: column; gap: var(--sp-3);
    padding: var(--sp-1) 0 0;
    font-variant-numeric: tabular-nums;
  }

  .overview {
    display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-6); margin: 0;
    padding: var(--sp-2) var(--sp-4); border-radius: var(--r-ctl);
    border: 1px solid var(--color-border); background: var(--color-panel2);
  }
  .ov-item { display: inline-flex; align-items: baseline; gap: var(--sp-3); min-width: 0; max-width: 100%; }
  .ov-item dt { font-size: var(--fs-xs); color: var(--color-subtext2); white-space: nowrap; }
  .ov-item dd {
    margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-text);
  }

  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; overflow-x: auto; }
  .row {
    display: grid;
    /* icône · langue · n° · détails · titre source · drapeaux */
    grid-template-columns: auto minmax(70px, auto) auto minmax(150px, 1.4fr) minmax(60px, 1fr) auto;
    align-items: center; gap: var(--sp-4);
    min-height: var(--ctl-h-sm); padding: 0 var(--sp-4); border-radius: var(--r-ctl);
    border: 1px solid transparent; background: transparent;
  }
  .row:hover { background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .kind-ico { display: inline-flex; color: var(--color-subtext2); }
  .lang { font-size: var(--fs-sm); color: var(--color-text); white-space: nowrap; }
  .idx, .tech { font-size: var(--fs-xs); color: var(--color-subtext2); white-space: nowrap; }
  .tech { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--color-subtext); }
  .title {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-sm); color: var(--color-text);
  }
  .title--empty { color: var(--color-subtext2); }
  .flags { display: inline-flex; gap: var(--sp-2); }
  .note { margin: 0; padding: var(--sp-1) var(--sp-2); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>
