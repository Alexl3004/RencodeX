<script lang="ts">
  import { onMount } from "svelte";

  type Props = {
    initialValue: string;
    /** Enter ou perte de focus. */
    oncommit: (value: string) => void;
    /** Escape. */
    oncancel: () => void;
  };
  let { initialValue, oncommit, oncancel }: Props = $props();

  let input = $state<HTMLInputElement | null>(null);

  // Focus + sélection au prochain frame, une fois l'input monté par le {#if} du parent
  onMount(() => {
    const id = requestAnimationFrame(() => {
      input?.focus();
      input?.select();
    });
    return () => cancelAnimationFrame(id);
  });
</script>

<input
  bind:this={input}
  class="inline-rename-input font-mono"
  value={initialValue}
  onclick={(e) => e.stopPropagation()}
  onblur={() => oncommit(input?.value ?? initialValue)}
  onkeydown={(e) => {
    // Empêche handleKeyboardNav (flèches, espace, F2...) de réagir pendant la saisie du nom.
    e.stopPropagation();
    if (e.key === "Enter") oncommit(input?.value ?? initialValue);
    if (e.key === "Escape") oncancel();
  }}
/>

<style>
  .inline-rename-input {
    width: 100%;
    min-width: 0;
    background: var(--color-bg, transparent);
    border: 1px solid var(--color-accent);
    border-radius: 4px;
    padding: 1px 4px;
    font-size: inherit;
    color: var(--color-text);
    outline: none;
  }
</style>
