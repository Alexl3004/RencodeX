<!--
  ShortcutKbd.svelte
  Pastille discrète affichant le raccourci clavier ACTUEL d'une action (alignée à
  droite dans un menu). Lit le store : elle suit les raccourcis personnalisés.
  N'affiche rien si l'action n'a pas de raccourci.
-->
<script lang="ts">
  import { shortcutLabel, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";

  let { id }: { id: ShortcutId } = $props();
  let label = $derived(shortcutLabel(id));
</script>

{#if label}
  <kbd class="shortcut-kbd">{label}</kbd>
{/if}

<style>
  .shortcut-kbd {
    margin-left: auto;
    padding-left: 16px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    letter-spacing: 0.02em;
    color: var(--color-subtext);
    opacity: 0.8;
    white-space: nowrap;
    pointer-events: none;
  }
</style>
