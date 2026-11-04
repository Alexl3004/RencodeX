<!--
  KvGroup — bloc compact « titre + lignes clé / valeur » des onglets Infos (rapport de fin) et Vérification.
  Un filet autour, un en-tête de 2xs en capitales (+ texte à droite facultatif), puis des <KvRow> serrées.
  Remplace SettingGroup / SettingRow là où la densité prime (inspecteur étroit).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, aside, children }: { title: string; aside?: string; children?: Snippet } = $props();
</script>

<section class="kg">
  <header class="kg-h">
    <h4 class="kg-t">{title}</h4>
    {#if aside}<span class="kg-a">{aside}</span>{/if}
  </header>
  <div class="kg-b">{@render children?.()}</div>
</section>

<style>
  .kg { border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .kg-h { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); padding: 2px var(--sp-4); background: color-mix(in srgb, var(--color-layer-2) 60%, var(--color-surface)); border-bottom: 1px solid var(--color-border); }
  .kg-t { margin: 0; font-size: var(--fs-2xs); font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--color-subtext); }
  .kg-a { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext); white-space: nowrap; }
  .kg-b { display: flex; flex-direction: column; }
</style>
