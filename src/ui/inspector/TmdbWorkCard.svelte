<!--
  TmdbWorkCard — fiche TMDB en lecture seule : affiche, titre (année), type · TMDB #id · saisons · épisodes,
  titre original, résumé. Partagée par « Identifier par ID TMDB » (aperçu avant confirmation) et par le bloc
  « Détection » (œuvre reconnue). Aucune action ici.
-->
<script lang="ts">
  import { Film, Tv } from "@lucide/svelte";
  import { fadeIn } from "#lib/actions/fadeIn";
  import type { Snippet } from "svelte";
  import type { TmdbPreview } from "#lib/stores/files/remoteKind";

  let { preview, label = "Fiche TMDB", children }: { preview: TmdbPreview; label?: string; children?: Snippet } = $props();

  // On retient l'adresse qui a échoué : une autre fiche retente son affiche d'elle-même.
  let failedUrl = $state<string | null>(null);
  let showPoster = $derived(!!preview.poster_url && failedUrl !== preview.poster_url);
</script>

<div class="idprev" role="group" aria-label={label}>
  {#if showPoster}
    <img
      use:fadeIn
      class="idposter"
      src={preview.poster_url}
      alt={`Affiche : ${preview.remote.title}`}
      width="74"
      height="111"
      referrerpolicy="no-referrer"
      onerror={() => (failedUrl = preview.poster_url)}
    />
  {:else}
    <div class="idposter idposter--none" aria-hidden="true">
      {#if preview.remote.media_type === "movie"}<Film class="w-5 h-5" />{:else}<Tv class="w-5 h-5" />{/if}
    </div>
  {/if}
  <div class="idinfo">
    <div class="idtitle select-text">{preview.remote.title}{preview.remote.year ? ` (${preview.remote.year})` : ""}</div>
    <div class="idmeta">
      {preview.remote.media_type === "movie" ? "Film" : "Série"} · TMDB #{preview.remote.provider_id}{#if preview.seasons}
        · {preview.seasons} saison{preview.seasons > 1 ? "s" : ""}{/if}{#if preview.episodes}
        · {preview.episodes} épisode{preview.episodes > 1 ? "s" : ""}{/if}
    </div>
    {#if preview.original_title && preview.original_title !== preview.remote.title}
      <div class="idmeta select-text">Titre original : {preview.original_title}</div>
    {/if}
    {#if preview.overview}<p class="idover select-text" title={preview.overview}>{preview.overview}</p>{/if}
    {#if children}<div class="idextra">{@render children()}</div>{/if}
  </div>
</div>

<style>
  .idprev { display: flex; gap: var(--sp-5); padding: var(--sp-3) var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--row-line); }
  .idposter { flex: none; width: 74px; height: 111px; object-fit: cover; border-radius: var(--radius-sm, 4px); border: 1px solid var(--color-border); background: var(--color-layer-2); }
  .idposter--none { display: grid; place-items: center; color: var(--color-subtext); }
  .idinfo { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .idtitle { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); overflow-wrap: anywhere; }
  .idmeta { font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .idextra { display: flex; flex-wrap: wrap; gap: var(--sp-2); margin-top: var(--sp-2); }
  .idover { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); display: -webkit-box; -webkit-line-clamp: 4; line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
</style>
