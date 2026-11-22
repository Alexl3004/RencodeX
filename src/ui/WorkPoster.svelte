<!--
  WorkPoster — affiche TMDB d'une œuvre (direction Studio), avec le monogramme en repli : œuvre non identifiée par la
  détection, affiche en chargement, fiche sans affiche, erreur réseau ou image qui ne se charge pas.
  L'affiche est demandée au store `posters` (une requête par œuvre, cache local) quand le composant apparaît.
    size « lg » : bloc d'infos de l'inspecteur (64 × 96) · « md » : en-tête d'œuvre de la file (24 × 32) ·
    « sm » : colonne de vues (16 × 20).
-->
<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { monogram } from "#lib/fileTable/rowModel";
  import { posters } from "#lib/stores/app/posters.svelte";

  let { title, files, size = "md" }: { title: string; files: readonly Pick<AppFile, "remote_kind">[]; size?: "sm" | "md" | "lg" } = $props();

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
  .wp--lg { width: 64px; height: 96px; border-radius: var(--r-ctl); font-size: var(--fs-md); }
  .wp img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>
