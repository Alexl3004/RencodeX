<!--
  TracksHead — tête de l'onglet Pistes (un ou plusieurs fichiers) : le résultat en une phrase, ce qui mérite l'attention, les actions
  à droite ; dessous, un bandeau quand la liste n'est pas celle du fichier final (filtre, source, différences) avec le retour.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "#components/base";

  let { title, note, aside = "", alerts = [], partial = null, children }: {
    title: string;
    note: string;
    /** Sous-titres trouvés à côté des vidéos et pas encore ajoutés. */
    aside?: string;
    alerts?: readonly string[];
    partial?: { text: string; back: string; reset: () => void } | null;
    /** Actions à droite. */
    children?: Snippet;
  } = $props();
</script>

<header class="th">
  <div class="th-sum">
    <p class="th-title">{title}</p>
    {#if note}<p class="th-note">{note}</p>{/if}
    {#if aside}<p class="th-note">{aside}</p>{/if}
    {#each alerts as a (a)}<p class="th-note th-note--warn">{a}</p>{/each}
  </div>
  {@render children?.()}
</header>
{#if partial}
  <div class="th-partial"><span>{partial.text}</span><Button size="sm" variant="ghost" onclick={partial.reset}>{partial.back}</Button></div>
{/if}

<style>
  .th { display: flex; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-5) var(--sp-4) var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .th-sum { flex: 1; min-width: 0; }
  .th-title { margin: 0; font-size: var(--fs-subtitle); line-height: 22px; font-weight: 600; color: var(--color-text); }
  .th-note { margin: 0; font-size: var(--fs-xs); line-height: 17px; color: var(--color-subtext); }
  .th-note--warn { color: var(--color-warning); }
  .th :global(.btn) { font-weight: 400; }
  .th-partial { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-6); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-text); }
</style>
