<!--
  ConfigRow — LA ligne « libellé / valeur » des onglets de l'inspecteur : libellé discret dans une colonne fixe,
  valeur en texte courant alignée à gauche (toutes les valeurs commencent au même endroit), filet fin entre deux lignes.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  type Props = { label: string; value?: string; title?: string; muted?: boolean; children?: Snippet };
  let { label, value, title, muted = false, children }: Props = $props();
</script>

<div class="irow" {title}>
  <span class="ilabel">{label}</span>
  {#if children}<span class="ival">{@render children()}</span>{:else}
    <span class={["ival break-words select-text", muted ? "text-subtext" : "text-text"]}>{value}</span>
  {/if}
</div>

<style>
  .irow {
    display: flex; align-items: baseline; gap: var(--sp-5); min-width: 0;
    padding: var(--sp-3) var(--sp-5);
    border-bottom: 1px solid var(--row-line);
  }
  .irow:last-child { border-bottom-color: transparent; }
  .ilabel { flex: 0 0 var(--irow-label, 7rem); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .ival { flex: 1 1 0; min-width: 0; font-size: var(--fs-sm); }
</style>
