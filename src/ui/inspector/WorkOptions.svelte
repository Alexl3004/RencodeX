<!--
  WorkOptions — fiches TMDB proposées pour une œuvre, une seule choisie : affiche, titre, « Animé, 2009, VO japonaise ».
  Partagée par la fenêtre « Choisir l'œuvre » et l'onglet Détection de l'inspecteur. Choisir n'applique rien.
  `onchoose` : un clic retient la fiche aussitôt, les flèches ne font que la parcourir.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import ReleasePoster from "#components/releases/ReleasePoster.svelte";
  import { workFacts, workKey } from "#lib/inspector/workChoice";
  import type { TmdbPreview } from "#lib/stores/files/remoteKind";

  let { options, selected, current, nearest, framed = false, onpick, onchoose }: {
    options: readonly TmdbPreview[];
    selected: TmdbPreview | null;
    /** Fiche déjà associée aux fichiers. */
    current: string | null;
    /** Premier résultat de la recherche. */
    nearest: TmdbPreview | null;
    /** Dans une grande fenêtre : liste encadrée, mention à droite. */
    framed?: boolean;
    onpick: (p: TmdbPreview) => void;
    onchoose?: (p: TmdbPreview) => void;
  } = $props();

  let listEl = $state<HTMLElement | null>(null);

  // La fiche choisie reste visible, même choisie au clavier depuis le champ de recherche.
  $effect(() => {
    void selected;
    listEl?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: "nearest" });
  });

  function onkeydown(e: KeyboardEvent, at: number) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const to = at + (e.key === "ArrowDown" ? 1 : -1);
    if (!options[to]) return;
    onpick(options[to]);
    listEl?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  }
</script>

<div class={["wo-list", framed && "wo-list--framed"]} role="radiogroup" aria-label="Œuvres proches" bind:this={listEl}>
  {#each options as p, i (workKey(p.remote))}
    {@const on = p === selected}
    {@const tag = workKey(p.remote) === current ? "Fiche actuelle" : p === nearest ? "Le plus proche" : ""}
    <Button variant="bare" class="wo {on ? 'wo--on' : ''}" role="radio" aria-checked={on} tabindex={on ? 0 : -1} onclick={() => (onchoose ?? onpick)(p)} onkeydown={(e: KeyboardEvent) => onkeydown(e, i)}>
      <ReleasePoster title={p.remote.title} poster={p.poster_url ?? undefined} />
      <span class={["wo-text", on && "wo-text--on"]}>
        <span class="wo-title">{p.remote.title || p.original_title}</span>
        <span>{workFacts(p)}</span>
        {#if tag && !framed}<span class="wo-tag">{tag}</span>{/if}
      </span>
      {#if tag && framed}<span class="wo-badge">{tag}</span>{/if}
    </Button>
  {/each}
</div>

<style>
  .wo-list { --poster-w: 40px; --poster-h: 60px; }
  .wo-list :global(.btn-bare.wo) { display: flex; align-items: flex-start; gap: var(--sp-5); width: 100%; padding: var(--sp-4) var(--sp-6); text-align: left; }
  .wo-list :global(.btn-bare.wo:hover) { background: var(--hover-veil); }
  .wo-list :global(.btn-bare.wo:active) { background: var(--press-veil); }
  .wo-list :global(.btn-bare.wo--on), .wo-list :global(.btn-bare.wo--on:hover) { background: var(--row-selected); box-shadow: var(--sh-row-bar-strong); }
  .wo-list :global(.btn-bare.wo:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .wo-text { min-width: 0; display: flex; flex-direction: column; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .wo-title {
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
    overflow-wrap: anywhere; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text);
  }
  .wo-tag { color: var(--color-text); }
  .wo-list--framed { overflow: hidden; background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .wo-list--framed :global(.btn-bare.wo) { align-items: center; padding-inline: var(--sp-5); }
  .wo-list--framed :global(.btn-bare.wo + .btn-bare.wo) { border-top: 1px solid var(--color-border); }
  .wo-badge { flex: none; margin-left: auto; padding: var(--sp-1) var(--sp-4); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); font-size: var(--fs-xs); color: var(--color-text); }
  /* Fond de sélection : le gris secondaire y passe sous 4,5:1 dans une fenêtre. */
  .wo-text--on { color: var(--color-text); }
</style>
