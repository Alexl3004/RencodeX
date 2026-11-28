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
  /* Maquettes du lot 2 : libellés dans une colonne de 96 px à 16 px du bord, valeurs en 12 px, rangées de 20 px sans
     filet (seules les sections sont séparées). */
  .irow {
    display: flex; align-items: baseline; min-width: 0;
    padding: var(--sp-1) var(--sp-6);
  }
  .ilabel { flex: 0 0 var(--irow-label, 6rem); min-width: 0; padding-right: var(--sp-4); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
  .ival { flex: 1 1 0; min-width: 0; font-size: var(--fs-xs); line-height: 1.42; }
</style>
