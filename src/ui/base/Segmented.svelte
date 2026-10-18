<script lang="ts" generics="T extends string | number | boolean">
  interface Option {
    id: T;
    label: string;
    /** Valeur secondaire atténuée (ex. « −15 % »). */
    hint?: string;
  }

  interface Props {
    options: readonly Option[];
    value: T;
    onchange: (id: T) => void;
    /** Nom accessible du groupe. */
    label: string;
    class?: string;
  }

  let { options, value, onchange, label, class: cls = "" }: Props = $props();
</script>

<div class={["segmented", cls]} role="group" aria-label={label}>
  {#each options as o (String(o.id))}
    <button
      type="button"
      class="segmented-btn"
      class:segmented-btn--on={value === o.id}
      aria-pressed={value === o.id}
      onclick={() => onchange(o.id)}
    >
      {o.label}{#if o.hint}<span class="segmented-hint">{o.hint}</span>{/if}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 2px;
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl);
  }
  .segmented-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 22px;
    padding: 0 10px;
    font-family: inherit;
    font-size: var(--fs-sm);
    white-space: nowrap;
    color: var(--color-subtext);
    background: transparent;
    border: 0;
    border-radius: calc(var(--r-ctl) - 1px);
    cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease), color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .segmented-btn:hover { color: var(--color-text); background: var(--color-muted); }
  .segmented-btn--on,
  .segmented-btn--on:hover { color: var(--color-text); background: var(--color-border2); }
  .segmented-hint { font-size: var(--fs-2xs); opacity: 0.6; }
</style>
