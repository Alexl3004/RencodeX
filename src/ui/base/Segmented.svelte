<script lang="ts" generics="T extends string | number | boolean">
  interface Option {
    id: T;
    label: string;
    /** Valeur secondaire atténuée (ex. « −15 % »). */
    hint?: string;
    /** Option grisée et non cliquable (reste visible). */
    disabled?: boolean;
  }

  interface Props {
    options: readonly Option[];
    value: T;
    onchange: (id: T) => void;
    /** Nom accessible du groupe. */
    label: string;
    class?: string;
    /** Version dense pour les tableaux (≈ 24 px de haut). */
    compact?: boolean;
    /** Tout le groupe grisé et non cliquable. */
    disabled?: boolean;
  }

  let { options, value, onchange, label, class: cls = "", compact = false, disabled = false }: Props = $props();
</script>

<div class={["segmented", compact && "segmented--compact", cls]} role="group" aria-label={label} aria-disabled={disabled || undefined}>
  {#each options as o (String(o.id))}
    <button
      type="button"
      class="segmented-btn"
      class:segmented-btn--on={value === o.id}
      aria-pressed={value === o.id}
      disabled={disabled || o.disabled}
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
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease), color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .segmented-btn:hover { color: var(--color-text); background: var(--color-muted); }
  .segmented-btn--on,
  .segmented-btn--on:hover { color: var(--color-text); background: var(--color-border2); }
  /* Appui : voile plus faible que le survol, texte atténué (voir --press-veil). L'option active garde son fond. */
  .segmented-btn:active:not(:disabled) { color: var(--color-subtext); transition: none; }
  .segmented-btn:not(.segmented-btn--on):active:not(:disabled) { background: var(--press-veil); }
  .segmented-btn:disabled { background: transparent; color: var(--color-text-disabled); }
  .segmented-btn--on:disabled { background: var(--color-muted); }
  .segmented--compact { flex-wrap: nowrap; padding: 1px; }
  .segmented--compact .segmented-btn { min-height: 20px; padding: 0 8px; font-size: var(--fs-xs); }
  .segmented-hint { font-size: var(--fs-2xs); opacity: 0.6; }
</style>
