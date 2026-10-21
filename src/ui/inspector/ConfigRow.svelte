<!-- ConfigRow — ligne « libellé / valeur » au gabarit de l'onglet Infos (.irow / .ilabel). -->
<script lang="ts">
  import type { Snippet } from "svelte";
  type Props = { label: string; value?: string; title?: string; muted?: boolean; children?: Snippet };
  let { label, value, title, muted = false, children }: Props = $props();
</script>

<div class="irow" {title}>
  <span class="ilabel">{label}</span>
  {#if children}{@render children()}{:else}
    <span class={["min-w-0 break-words text-body select-text", muted ? "text-subtext" : "text-text"]}>{value}</span>
  {/if}
</div>

<style>
  .irow {
    display: flex; align-items: baseline; gap: var(--sp-5); min-width: 0;
    padding: var(--sp-3) var(--sp-5);
    border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent);
  }
  .irow:last-child { border-bottom-color: transparent; }
  .ilabel { flex: 0 0 6rem; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
