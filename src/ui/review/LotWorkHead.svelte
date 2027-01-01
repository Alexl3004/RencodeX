<!-- LotWorkHead — tête du panneau d'une œuvre (revue avant encodage, synthèse) : affiche, titre, précision, taille avant → après, action facultative, repli. Même aspect que GroupHeader (file). -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronDown } from "@lucide/svelte";
  import { Button } from "#components/base";
  import WorkPoster from "#components/WorkPoster.svelte";
  import WorkSizeStat from "#components/fileTable/WorkSizeStat.svelte";
  import type { WorkSizes } from "#lib/fileTable/queueHead";
  import type { AppFile } from "#lib/stores/types";

  let { title, meta, files, sizes, closed, ontoggle, action }: {
    title: string;
    meta: string;
    files: readonly AppFile[];
    sizes: WorkSizes | null;
    closed: boolean;
    ontoggle: () => void;
    action?: Snippet;
  } = $props();
  const label = $derived(closed ? "Déplier" : "Replier");
</script>

<div class="lot-panel lot-panel--first lw" class:lot-panel--last={closed}>
  <Button variant="ghost" class="lw-main" aria-expanded={!closed} title={label} onclick={ontoggle}>
    <WorkPoster {title} {files} size="head" />
    <span class="lw-text"><span class="lw-title">{title}</span><span class="lw-meta">{meta}</span></span>
  </Button>
  {#if sizes}<span class="lw-stat"><WorkSizeStat {sizes} /></span>{/if}
  {@render action?.()}
  <!-- Même action que le titre : hors de l'ordre de tabulation. -->
  <Button variant="ghost" class="lw-fold" tabindex={-1} title={label} aria-label="{label} {title}" onclick={ontoggle}>
    <ChevronDown class="ico lw-chev {closed ? 'lw-chev--closed' : ''}" aria-hidden="true" />
  </Button>
</div>

<style>
  .lw { display: flex; align-items: center; gap: var(--sp-4); min-height: 52px; padding-right: var(--sp-4); }
  .lw :global(.btn.lw-main) {
    flex: 1 1 0; display: flex; justify-content: flex-start; gap: var(--sp-5); min-width: 0; height: 52px; padding: 0 0 0 var(--sp-5);
    border: 0; border-radius: inherit; background-color: transparent; font-weight: 400; text-align: left; color: var(--color-text);
  }
  .lw-text { display: flex; flex-direction: column; min-width: 0; }
  .lw-title, .lw-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lw-title { font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.35; }
  .lw-meta { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .lw :global(.btn.lw-fold) { flex: none; min-width: 0; padding: 0 var(--sp-4); color: var(--color-subtext); }
  .lw :global(.lw-chev) { transition: transform calc(120ms * var(--motion-scale, 1)) ease; }
  .lw :global(.lw-chev--closed) { transform: rotate(-90deg); }
  @container lot (width < 760px) { .lw-stat { display: none; } }
</style>
