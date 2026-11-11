<!--
  KvGroup — bloc compact « titre + lignes clé / valeur » des onglets Infos (rapport de fin) et Vérification.
  Sans boîte : un titre de section (.section-title, + texte à droite facultatif), un filet, puis des <KvRow> serrées séparées
  par des filets — la même grammaire que VerdictStrip et les autres onglets. Remplace SettingGroup / SettingRow là où la
  densité prime (inspecteur étroit).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, aside, children }: { title: string; aside?: string; children?: Snippet } = $props();
</script>

<section class="kg">
  <header class="kg-h">
    <h4 class="section-title">{title}</h4>
    {#if aside}<span class="kg-a">{aside}</span>{/if}
  </header>
  <div class="kg-b">{@render children?.()}</div>
</section>

<style>
  .kg { min-width: 0; }
  .kg-h { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); padding: 0 var(--sp-4) var(--sp-2); border-bottom: 1px solid var(--row-line); }
  .kg-a { font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); white-space: nowrap; }
  .kg-b { display: flex; flex-direction: column; }
</style>
