<!--
  Flyout — volet ancré à un bouton (WinUI « Flyout ») : contenu riche (champs, réglages) ouvert sous / au-dessus de
  son déclencheur, fermé par Échap, un clic dehors ou `open = false`. S'appuie sur le Popover de Skeleton (placement,
  focus, couche) ; le déclencheur est un <Button> de l'app (`variant`, `size`, `class`, contenu `trigger`).

  Usage :
    <Flyout label="Deux points" variant="secondary" bind:open>
      {#snippet trigger()}Deux points <ChevronDown class="ico" />{/snippet}
      … contenu …
    </Flyout>
  `data-surface="flyout"` sur le contenu : les écouteurs globaux (Échap du calage…) savent qu'un volet est ouvert.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import Button from "./Button.svelte";

  type Placement = "bottom-start" | "bottom-end" | "top-start" | "top-end" | "bottom" | "top" | "left-start" | "right-start";

  let {
    label,
    open = $bindable(false),
    placement = "bottom-start",
    variant = "secondary",
    size = "sm",
    disabled = false,
    title,
    triggerClass = "",
    width = 320,
    trigger,
    children,
  }: {
    /** Nom accessible du volet (et du déclencheur si `title` est absent). */
    label: string;
    open?: boolean;
    placement?: Placement;
    variant?: "default" | "primary" | "secondary" | "ghost";
    size?: "sm" | "md";
    disabled?: boolean;
    title?: string;
    triggerClass?: string;
    /** Largeur du volet en px (bornée à la fenêtre). */
    width?: number;
    trigger: Snippet;
    children: Snippet;
  } = $props();
</script>

<Popover {open} onOpenChange={(d) => (open = d.open)} positioning={{ placement, gutter: 6 }}>
  <Popover.Trigger>
    {#snippet element(attrs)}
      <Button {...attrs} {variant} {size} {disabled} class={triggerClass} title={title ?? label} aria-haspopup="dialog">{@render trigger()}</Button>
    {/snippet}
  </Popover.Trigger>
  <Portal>
    <Popover.Positioner>
      <Popover.Content class="flyout" data-surface="flyout" aria-label={label} style="--flyout-w: {width}px;">
        {#if open}{@render children()}{/if}
      </Popover.Content>
    </Popover.Positioner>
  </Portal>
</Popover>

<style>
  /* Rendu dans un Portal : hors du scope du composant, d'où :global. */
  :global(.flyout) {
    display: flex; flex-direction: column; gap: var(--sp-4);
    width: var(--flyout-w); max-width: calc(100vw - 2 * var(--sp-5)); max-height: min(70vh, 640px); overflow-y: auto;
    padding: var(--sp-5); border-radius: var(--r-card); border: 1px solid var(--color-border);
    background: var(--color-layer-3); box-shadow: var(--sh-popover); z-index: 60;
    font-family: var(--font-ui), sans-serif; color: var(--color-text);
  }
  :global(.flyout:focus-visible) { outline: none; }
</style>
