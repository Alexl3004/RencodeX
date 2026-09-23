<!-- KeyCapture.svelte — affiche une combinaison et capture la prochaine frappe au clic. -->
<script lang="ts">
  import { shortcutsStore, bindingLabel, type Binding } from "$lib/stores/shortcuts.store.svelte";

  let { value = $bindable<Binding | null>(null) }: { value?: Binding | null } = $props();

  let capturing = $state(false);

  function setCapturing(v: boolean) {
    capturing = v;
    shortcutsStore.capturing = v; // fait taire le ShortcutManager
  }

  function onKeydown(e: KeyboardEvent) {
    if (!capturing) return;
    // Phase capture + stopImmediatePropagation : ni ShortcutManager ni la modale ne voient la touche.
    e.preventDefault();
    e.stopImmediatePropagation();
    if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
    if (e.key === "Escape") return setCapturing(false);
    value = {
      ctrl: e.ctrlKey || e.metaKey || undefined,
      shift: e.shiftKey || undefined,
      alt: e.altKey || undefined,
      key: e.key.length === 1 ? e.key.toLowerCase() : e.key,
    };
    setCapturing(false);
  }

  // Sécurité : si le composant disparaît en pleine capture, on libère le manager.
  $effect(() => () => {
    if (capturing) shortcutsStore.capturing = false;
  });
</script>

<svelte:window onkeydowncapture={onKeydown} />

<button type="button" class="capture" class:capturing onclick={() => setCapturing(true)}>
  {#if capturing}
    Frappez une combinaison…
  {:else if value}
    {bindingLabel(value).join("+")}
  {:else}
    —
  {/if}
</button>

<style>
  .capture {
    min-width: 120px;
    height: 24px;
    padding: 0 10px;
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    color: var(--color-text);
    background: var(--color-panel2);
    border: 1px solid var(--color-border2);
    border-radius: var(--radius-xs);
    cursor: pointer;
  }
  .capture.capturing {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }
</style>