<!-- ServiceFoot.svelte — bas d'un panneau : boutons et note, sous un filet, toujours collés au bord inférieur. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { note, tone, children }: {
    /** Phrase atténuée, avant les boutons. */
    note?: string;
    tone?: "warn";
    children?: Snippet;
  } = $props();
</script>

<div class="svf">{#if note}<small class={tone}>{note}</small>{/if}{@render children?.()}</div>

<style>
  .svf { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-5); min-height: var(--ctl-h-md); margin-top: auto; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  small { flex: 1 1 calc(var(--ctl-h-lg) * 4); min-width: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  small.warn { color: var(--color-warning); }
  /* Texte rouge à même la carte : lisible sur tous les thèmes clairs. */
  .svf :global(.btn.btn-danger:not(:hover, :active)) { background-color: transparent; border-color: var(--color-border2); }
</style>
