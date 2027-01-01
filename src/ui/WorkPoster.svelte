<!--
  WorkPoster — affiche TMDB d'une œuvre (direction Studio), avec le monogramme en repli : œuvre non identifiée par la
  détection, affiche en chargement, fiche sans affiche, erreur réseau ou image qui ne se charge pas.
  L'affiche est demandée au store `posters` (une requête par œuvre, cache local) quand le composant apparaît.
    size « sheet » : fiche d'œuvre de la file (80 × 118) · « head » : en-tête d'œuvre de la file (28 × 40) · « xl » : onglet Détection (92 × 138) · « row » : une ligne par œuvre (40 × 60) · « lg » : bloc d'infos de l'inspecteur (64 × 96) · « md » : 24 × 32 ·
    « sm » : colonne de vues (16 × 20).
-->
<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { monogram } from "#lib/fileTable/rowModel";
  import { posters } from "#lib/stores/app/posters.svelte";

  let { title, files, size = "md" }: { title: string; files: readonly Pick<AppFile, "remote_kind">[]; size?: "sm" | "md" | "row" | "head" | "lg" | "xl" | "sheet" } = $props();

  const ref = $derived(workTmdbRef(files));
  const poster = $derived(posters.get(ref));
  let failedUrl = $state<string | null>(null);
  const url = $derived(poster?.status === "ok" && poster.url !== failedUrl ? poster.url : null);

  $effect(() => { if (ref) posters.request(ref); });
</script>

<span class="wp wp--{size}" aria-hidden="true">
  {#if url}
    <img use:fadeIn src={url} alt="" draggable="false" loading="lazy" onerror={() => (failedUrl = url)} />
  {:else}
    {monogram(title)}
  {/if}
</span>

<style>
  .wp {
    flex: none; display: inline-flex; align-items: center; justify-content: center; overflow: hidden;
    background: var(--color-layer-3); border: 1px solid var(--color-border2);
    font-weight: 600; color: var(--color-subtext); line-height: 1;
  }
  .wp--md { width: 24px; height: 32px; border-radius: var(--r-ctl); font-size: var(--fs-2xs); }
  .wp--sm { width: 16px; height: 20px; border-radius: 2px; font-size: var(--fs-2xs); }
  .wp--row { width: 40px; height: 60px; border-radius: var(--r-ctl); font-size: var(--fs-xs); }
  .wp--head { width: 28px; height: 40px; border-radius: var(--r-ctl); font-size: var(--fs-2xs); }
  .wp--sheet { width: 80px; height: 118px; border-radius: var(--r-ctl); font-size: var(--fs-display); }
  .wp--lg { width: 64px; height: 96px; border-radius: var(--r-ctl); font-size: var(--fs-md); }
  .wp--xl { width: 92px; height: 138px; border-radius: var(--r-ctl); font-size: var(--fs-subtitle); }
  .wp img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>
