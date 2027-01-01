<!-- ServiceChoices.svelte — choix unique d'un panneau : un bouton radio par option, avec son explication. -->
<script lang="ts" generics="T extends string">
  import type { Snippet } from "svelte";

  let { label, options, value, onchange, action }: {
    label: string;
    options: readonly { id: T; label: string; desc?: string }[];
    value: T;
    onchange: (id: T) => void;
    /** À droite de chaque option (retirer…). */
    action?: Snippet<[T]>;
  } = $props();
  const uid = $props.id();
</script>

<div class="svo" role="radiogroup" aria-label={label}>
  {#each options as o (o.id)}
    <div class="svo-row">
      <label>
        <input type="radio" name={uid} checked={value === o.id} onchange={() => onchange(o.id)} />
        <span>{o.label}{#if o.desc}<small>{o.desc}</small>{/if}</span>
      </label>
      {#if action}{@render action(o.id)}{/if}
    </div>
  {/each}
</div>

<style>
  .svo { display: flex; flex-direction: column; }
  :global(p) + .svo { margin-top: var(--sp-5); }
  .svo-row { display: flex; align-items: center; gap: var(--sp-4); border-top: 1px solid var(--color-border); }
  label { flex: 1 1 0; min-width: 0; display: flex; gap: var(--sp-5); padding: var(--sp-5) 0; overflow-wrap: anywhere; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  input { flex: none; width: 16px; height: 16px; margin: var(--sp-1) 0 0; accent-color: var(--color-accent-fill); }
  small { display: block; margin-top: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
