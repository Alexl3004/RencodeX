<!--
  MediaThumb — image d'un fichier qui remplit son cadre (bandeau et mosaïque de la tête de l'inspecteur).
  Même capture que la file (store `thumbnails`) et même flou anti-spoil. Décorative : le titre est juste à côté.
-->
<script lang="ts">
  import { ImageOff } from "@lucide/svelte";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { thumbAt } from "#lib/fileTable/gridModel";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { thumbnails } from "#lib/stores/app/thumbnails.svelte";
  import type { AppFile } from "#lib/stores/types";

  let { file }: { file: AppFile } = $props();

  const thumb = $derived(thumbnails.get(file.path));
  const analysed = $derived(file.status !== "pending" && file.status !== "analysing" && file.duration_secs > 0);
  $effect(() => { if (analysed) thumbnails.request(file.path, thumbAt(file.duration_secs)); });
</script>

<span class="mth" aria-hidden="true">
  {#if thumb?.status === "ok"}
    <img use:fadeIn class:mth-veiled={spoilerGuard.blur} src={thumb.src} alt="" draggable="false" />
  {:else if thumb?.status === "error"}
    <ImageOff class="ico" />
  {/if}
</span>

<style>
  .mth { width: 100%; height: 100%; min-width: 0; overflow: hidden; display: flex; align-items: center; justify-content: center; background: var(--color-track); color: var(--color-subtext); }
  .mth img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .mth img.mth-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
</style>
