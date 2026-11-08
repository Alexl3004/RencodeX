<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLAttributes<HTMLElement>, "class" | "children" | "title"> {
    title?: string;
    description?: string;
    /** Sans padding : à utiliser quand le contenu est une suite de <SettingRow> (qui gèrent le leur). */
    flush?: boolean;
    class?: string;
    actions?: Snippet;
    children?: Snippet;
  }

  let { title, description, flush = false, class: cls = "", actions, children, ...rest }: Props = $props();
</script>

<section class={["card", flush && "card--flush", cls]} {...rest}>
  {#if title || actions}
    <header class="card-head">
      <div class="card-titles">
        {#if title}<h3 class="card-title">{title}</h3>{/if}
        {#if description}<p class="card-desc">{description}</p>{/if}
      </div>
      {#if actions}<div class="card-actions">{@render actions()}</div>{/if}
    </header>
  {/if}
  <div class="card-body">{@render children?.()}</div>
</section>

<style>
  .card {
    background: var(--color-layer-2);
    border: 1px solid var(--color-border);
    border-radius: var(--r-card);
    overflow: hidden;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-5);
    padding: var(--sp-5) var(--sp-6);
    border-bottom: 1px solid var(--color-border);
  }
  .card-titles { min-width: 0; }
  .card-title {
    margin: 0;
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
  }
  .card-desc {
    margin: 2px 0 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .card-actions { display: flex; align-items: center; gap: var(--sp-4); flex-shrink: 0; }
  .card-body { padding: var(--sp-6); }
  .card--flush .card-body { padding: 0; }
  /* Lignes de réglages empilées : filet entre deux lignes */
  .card-body > :global(.setting-row + .setting-row) { border-top: 1px solid var(--color-border); }
</style>
