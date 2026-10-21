<!--
  CommandeSection — section repliable de l'onglet Commande : en-tête de 32 px (même gabarit que l'en-tête
  du tableau et les en-têtes de groupe de Pistes), chevron, titre, compteur ; corps sans animation parasite.
  État contrôlé par le parent (`open` + `onToggle`).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronDown } from "@lucide/svelte";
  import { Badge, Button } from "$components/base";

  type Props = { title: string; count?: number; open: boolean; onToggle: () => void; children?: Snippet; hint?: string };
  let { title, count, open, onToggle, children, hint }: Props = $props();
  const uid = $props.id();
</script>

<section class="sec">
  <Button variant="ghost" class="sec-head" aria-expanded={open} aria-controls={`cmd-${uid}`} title={hint} onclick={onToggle}>
    <ChevronDown size={14} aria-hidden="true" class={["shrink-0 text-subtext transition-transform", !open && "-rotate-90"]} />
    <span class="sec-title">{title}</span>
    {#if count !== undefined}<Badge tone="muted" pill>{count}</Badge>{/if}
  </Button>
  {#if open}
    <div id={`cmd-${uid}`} class="sec-body">{@render children?.()}</div>
  {/if}
</section>

<style>
  .sec { border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
  .sec :global(.sec-head) {
    width: 100%; height: 32px; justify-content: flex-start; gap: var(--sp-4);
    padding: 0 var(--sp-5); border-radius: 0; background: var(--color-panel);
    font-size: var(--fs-sm); font-weight: 500; color: var(--color-subtext);
  }
  .sec-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sec-body { padding: var(--sp-4) var(--sp-5); }
</style>
