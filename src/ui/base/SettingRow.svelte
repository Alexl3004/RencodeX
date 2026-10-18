<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class" | "children" | "title"> {
    title: string;
    description?: string;
    /** id du contrôle associé : le titre devient un <label for>. */
    for?: string;
    /** Contrôle sous le texte au lieu d'être à droite (champs larges, listes). */
    stacked?: boolean;
    disabled?: boolean;
    class?: string;
    /** Icône optionnelle à gauche du titre. */
    icon?: Snippet;
    /** Contrôle (switch, select, bouton…), affiché à droite. */
    children?: Snippet;
  }

  let {
    title,
    description,
    for: forId,
    stacked = false,
    disabled = false,
    class: cls = "",
    icon,
    children,
    ...rest
  }: Props = $props();
</script>

<div class={["setting-row", stacked && "setting-row--stacked", disabled && "setting-row--disabled", cls]} {...rest}>
  {#if icon}<span class="sr-icon">{@render icon()}</span>{/if}
  <div class="sr-text">
    {#if forId}
      <label class="sr-title" for={forId}>{title}</label>
    {:else}
      <div class="sr-title">{title}</div>
    {/if}
    {#if description}<div class="sr-desc">{description}</div>{/if}
  </div>
  {#if children}<div class="sr-control">{@render children()}</div>{/if}
</div>

<style>
  .setting-row {
    display: flex;
    align-items: center;
    gap: var(--sp-5);
    min-height: 48px;
    padding: var(--sp-4) var(--sp-6);
  }
  .sr-icon { display: inline-flex; flex-shrink: 0; color: var(--color-subtext); }
  .sr-text { flex: 1; min-width: 0; }
  .sr-title {
    font-size: var(--fs-md);
    color: var(--color-text);
    line-height: 1.3;
  }
  .sr-desc {
    margin-top: 2px;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.35;
  }
  .sr-control { display: flex; align-items: center; gap: var(--sp-4); flex-shrink: 0; }

  .setting-row--stacked { flex-wrap: wrap; align-items: stretch; }
  .setting-row--stacked .sr-text { flex-basis: 100%; }
  .setting-row--stacked .sr-control { flex: 1 1 100%; flex-shrink: 1; }

  .setting-row--disabled { opacity: .5; pointer-events: none; }
</style>
