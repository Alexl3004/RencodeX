<!--
  EditPanel — zone de réglage du Studio (sous la liste) : hauteur fixe, un seul contenu à la fois. Titre et résumé court,
  lignes de réglage (`children`), actions en bas (`foot`). Toujours les mêmes places, quel que soit l'élément choisi.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { X } from "@lucide/svelte";
  import { Button } from "#components/base";

  let { title, aside = "", head, children, foot, onclose }: {
    title: string;
    aside?: string;
    /** Commande à droite du titre (« Appliquer à la série… », style). */
    head?: Snippet;
    children?: Snippet;
    foot?: Snippet;
    onclose: () => void;
  } = $props();
</script>

<section class="ep" aria-label={title}>
  <header class="ep-line ep-head">
    <h2>{title}</h2>
    <span class="ep-aside">{aside}</span>
    {@render head?.()}
    <Button size="sm" variant="ghost" class="ep-x" aria-label="Fermer le réglage" title="Fermer (Échap)" onclick={onclose}><X class="ico" aria-hidden="true" /></Button>
  </header>
  {@render children?.()}
  {#if foot}<div class="ep-line ep-foot">{@render foot()}</div>{/if}
</section>

<style>
  .ep { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); }
  .ep-head h2 { flex: none; margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .ep-aside { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .ep-head :global(.btn.ep-x) { width: var(--ctl-h-sm); padding: 0; justify-content: center; margin-right: calc(-1 * var(--sp-2)); }
  .ep-foot { margin-top: auto; }
  /* Lignes et textes des contenus (rendus par les outils). */
  .ep :global(.ep-line) { flex: none; display: flex; align-items: center; gap: var(--sp-3); min-width: 0; min-height: var(--ctl-h-sm); }
  .ep :global(.ep-gap) { flex: 1 1 0; min-width: 0; }
  .ep :global(.ep-k) { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .ep :global(.ep-text) { margin: 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); }
  .ep :global(.ep-cut) { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ep :global(.ep-v) { flex: none; min-width: 5.5rem; font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .ep :global(.ep-v.ep-cut) { flex: 1 1 0; min-width: 0; }
  .ep :global(.ep-line .btn) { flex: none; min-width: 0; white-space: nowrap; }
  .ep :global(.ep-line input.ctl-input) { min-width: 0; font-size: var(--fs-xs); }
</style>
