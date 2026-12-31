<!--
  ShowInspectorButton — rouvre l'inspecteur replié. Un seul bouton pour la file, la revue avant encodage, le lot en
  cours et la synthèse de fin : même icône, même place (dernier de la barre, après un filet). Inspecteur affiché, ou fenêtre trop étroite pour
  lui : rien.
-->
<script lang="ts">
  import { PanelRightOpen } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";

  let { class: cls = "" }: { class?: string } = $props();
</script>

{#if !inspectorPanel.shown && inspectorPanel.roomy}
  <span class="sep" aria-hidden="true"></span>
  <Button variant="ghost" size="sm" class="show-inspector {cls}" title={withShortcut("Afficher l'inspecteur", "toggle-inspector")}
    aria-label="Afficher l'inspecteur" onclick={() => inspectorPanel.set(false)}>
    <PanelRightOpen class="ico" aria-hidden="true" />
  </Button>
{/if}

<style>
  .sep { width: 1px; height: var(--sp-6); flex-shrink: 0; background: var(--color-border); }
  :global(.show-inspector) { flex-shrink: 0; padding: 0 var(--sp-3); color: var(--color-subtext); }
  :global(.show-inspector:hover) { color: var(--color-text); }
</style>
