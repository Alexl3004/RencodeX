<!--
  SearchField — champ de recherche / filtre : loupe à gauche, bouton « effacer » à droite dès qu'il y a du texte,
  et, pour un champ ciblé par le raccourci de recherche (`hotkey`), l'indice de touche tant qu'il est vide et sans focus.
  Échap efface le texte (et s'arrête là) ; champ déjà vide : l'appelant décide via son propre `onkeydown`.
  Le champ lui-même est un <Field> : même voile, même focus que les autres saisies.
-->
<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";
  import { Search, X } from "@lucide/svelte";
  import Field from "./Field.svelte";
  import Button from "./Button.svelte";
  import { shortcutLabel } from "#lib/stores/prefs/shortcuts.store.svelte";

  interface Props extends Omit<HTMLInputAttributes, "class" | "size" | "value"> {
    value: string;
    /** Nom accessible du champ. */
    label: string;
    size?: "sm" | "md";
    mono?: boolean;
    /** Champ ciblé par le raccourci « Rechercher » (Ctrl+F) : pose `data-search-field` et affiche la touche. */
    hotkey?: boolean;
    /** Classe du conteneur (largeur, flex…). */
    class?: string;
    el?: HTMLInputElement | null;
  }

  let {
    value = $bindable(""),
    label,
    size = "md",
    mono = false,
    hotkey = false,
    class: cls = "",
    el = $bindable(null),
    onkeydown,
    ...rest
  }: Props = $props();

  const keyHint = $derived(hotkey ? shortcutLabel("focus-search") : null);

  function clear() {
    value = "";
    el?.focus();
  }

  function onKey(e: KeyboardEvent & { currentTarget: EventTarget & HTMLInputElement }) {
    if (e.key === "Escape" && value) {
      e.preventDefault();
      e.stopPropagation();
      value = "";
      return;
    }
    onkeydown?.(e);
  }
</script>

<div class={["search-field", `search-field--${size}`, value && "search-field--filled", keyHint && "search-field--hint", cls]}>
  <Search class="search-field-ico" aria-hidden="true" />
  <Field
    {size}
    {mono}
    type="search"
    class="search-field-input"
    aria-label={label}
    autocomplete="off"
    spellcheck={false}
    data-search-field={hotkey || undefined}
    bind:el
    bind:value
    onkeydown={onKey}
    {...rest}
  />
  {#if value}
    <Button variant="ghost" size="sm" class="search-field-clear" title="Effacer (Échap)" aria-label="Effacer la recherche" onclick={clear}>
      <X class="ico-sm" aria-hidden="true" />
    </Button>
  {:else if keyHint}
    <kbd class="search-field-key" aria-hidden="true">{keyHint}</kbd>
  {/if}
</div>

<style>
  .search-field { position: relative; display: flex; align-items: center; min-width: 0; }
  .search-field :global(.search-field-ico) {
    position: absolute; left: var(--sp-4); width: 14px; height: 14px;
    color: var(--color-subtext2); pointer-events: none;
    transition: color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .search-field:focus-within :global(.search-field-ico) { color: var(--color-subtext); }
  .search-field :global(.ctl-input.search-field-input) { width: 100%; padding-left: calc(var(--sp-4) + 14px + var(--sp-3)); }
  .search-field--filled :global(.ctl-input.search-field-input) { padding-right: var(--ctl-h-sm); }
  .search-field--hint :global(.ctl-input.search-field-input) { padding-right: calc(var(--sp-7) + var(--sp-7)); }
  /* La croix native de type="search" ferait doublon avec le bouton. */
  .search-field :global(.search-field-input::-webkit-search-cancel-button) { display: none; }

  .search-field :global(.btn.search-field-clear) {
    position: absolute; right: 2px;
    width: calc(var(--ctl-h-sm) - var(--sp-2)); height: calc(var(--ctl-h-sm) - var(--sp-2)); min-height: 0; padding: 0;
    color: var(--color-subtext); background-color: transparent; border-radius: var(--radius-sm);
  }
  .search-field--md :global(.btn.search-field-clear) { right: var(--sp-2); }
  .search-field :global(.btn.search-field-clear:hover) { color: var(--color-text); }

  /* Indice de touche : discret, effacé dès que le champ prend le focus. */
  .search-field-key {
    position: absolute; right: var(--sp-3);
    padding: 1px var(--sp-2);
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); line-height: 1.4;
    color: var(--color-subtext2); background: var(--hover-veil); border-radius: var(--radius-sm);
    white-space: nowrap; pointer-events: none;
    transition: opacity calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .search-field:focus-within .search-field-key { opacity: 0; }
</style>
