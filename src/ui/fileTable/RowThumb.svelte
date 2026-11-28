<!--
  RowThumb — miniature à gauche d'une ligne de la liste (Paramètres › Apparence › Affichage de la file › Miniature).
    « capture » : image tirée du fichier (store `thumbnails`, demandée quand la ligne apparaît, annulée si elle sort avant).
    « poster »  : affiche TMDB de l'œuvre (store `posters`, une requête par œuvre identifiée) ; capture en repli.
  Hauteur = hauteur de ligne moins une marge ; largeur 16:9 ou 2:3 (voir --rthumb-* dans FileListRow et ColumnHeader).
-->
<script lang="ts">
  import { ImageOff } from "@lucide/svelte";
  import type { AppFile } from "#lib/stores/types";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { thumbnails } from "#lib/stores/app/thumbnails.svelte";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { thumbAt } from "#lib/fileTable/gridModel";
  import { workTmdbRef } from "#lib/fileTable/posterModel";

  let { file, kind }: { file: AppFile; kind: "capture" | "poster" } = $props();

  const analysed = $derived(file.status !== "analysing" && file.duration_secs > 0);
  const ref = $derived(kind === "poster" ? workTmdbRef([file]) : null);
  const poster = $derived(ref ? posters.get(ref) : undefined);
  let failedUrl = $state<string | null>(null);
  const posterUrl = $derived(poster?.status === "ok" && poster.url !== failedUrl ? poster.url : null);
  const thumb = $derived(thumbnails.get(file.path));
  /** Affiche demandée mais absente (œuvre non identifiée, fiche sans affiche) : la capture prend le relais. */
  const wantCapture = $derived(kind === "capture" || (poster !== undefined && poster.status !== "loading" && !posterUrl) || (kind === "poster" && !ref));

  $effect(() => { if (ref) posters.request(ref); });

  function visible(node: HTMLElement) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) {
          if (analysed && wantCapture) thumbnails.request(file.path, thumbAt(file.duration_secs));
        } else if (thumbnails.get(file.path)?.status === "loading") {
          thumbnails.cancel(file.path);
        }
      }
    }, { rootMargin: "200px" });
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
</script>

<span class="rthumb rthumb--{kind}" aria-hidden="true" use:visible>
  {#if posterUrl}
    <img use:fadeIn src={posterUrl} alt="" draggable="false" loading="lazy" onerror={() => (failedUrl = posterUrl)} />
  {:else if wantCapture && thumb?.status === "ok"}
    <img use:fadeIn class:rthumb-veiled={spoilerGuard.blur} src={thumb.src} alt="" draggable="false" />
  {:else if thumb?.status === "error"}
    <ImageOff class="rthumb-ph" />
  {/if}
</span>

<style>
  .rthumb {
    grid-area: thumb; flex: none; position: relative; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    height: var(--rthumb-h); width: calc(var(--rthumb-h) * 16 / 9);
    border-radius: var(--radius-sm); background: var(--color-layer-2); color: var(--color-subtext2);
  }
  .rthumb--poster { width: calc(var(--rthumb-h) * 2 / 3); }
  .rthumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* Anti-spoil : même flou que les vignettes de la grille. */
  .rthumb img.rthumb-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .rthumb :global(.rthumb-ph) { width: 12px; height: 12px; }
</style>
