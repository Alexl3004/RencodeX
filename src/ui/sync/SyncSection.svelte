<!--
  SyncSection — section du panneau de réglages du calage : titre discret (et valeur à droite), contenu, filet bas.
  Même grammaire que les sections de l'inspecteur : typographie et filets, pas de carte.
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, aside = "", children }: { title: string; aside?: string; children: Snippet } = $props();
</script>

<section class="ss" aria-label={title}>
  <header class="ss-head">
    <h2 class="ss-title">{title}</h2>
    {#if aside}<span class="ss-aside">{aside}</span>{/if}
  </header>
  <div class="ss-body">{@render children()}</div>
</section>

<style>
  .ss { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-5) var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .ss:last-child { border-bottom: 0; }
  .ss-head { display: flex; align-items: baseline; gap: var(--sp-4); }
  .ss-title { margin: 0; font-size: var(--fs-xs); font-weight: 600; letter-spacing: 0.02em; color: var(--color-subtext); }
  .ss-aside { margin-left: auto; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .ss-body { display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; }
</style>
