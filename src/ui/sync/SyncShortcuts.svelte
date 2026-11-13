<!--
  SyncShortcuts — aide-mémoire des raccourcis du calage (panneau). Lit le store : suit les raccourcis personnalisés.
  `ids` : ceux qui ont un sens dans la vue (ex. pas d'« Enregistrer » pour une piste interne).
-->
<script lang="ts">
  import ShortcutKbd from "#components/ShortcutKbd.svelte";
  import { shortcutsStore, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";

  let { ids }: { ids: readonly ShortcutId[] } = $props();
  const rows = $derived(ids.map((id) => shortcutsStore.shortcuts.find((s) => s.id === id)).filter((s) => !!s));
</script>

<ul class="ks">
  {#each rows as s (s.id)}
    <li class="ks-row"><span class="ks-lbl">{s.description}</span><ShortcutKbd id={s.id} /></li>
  {/each}
</ul>

<style>
  .ks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .ks-row { display: flex; align-items: center; gap: var(--sp-4); min-height: 26px; border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ks-row:last-child { border-bottom: 0; }
  .ks-lbl { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
