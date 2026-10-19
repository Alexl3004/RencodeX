<script lang="ts">
  import { ArrowUp, ArrowDown, ArrowUpDown } from "@lucide/svelte";

  interface Props {
    label: string;
    active: boolean;
    dir: "asc" | "desc";
    onsort: () => void;
  }

  let { label, active, dir, onsort }: Props = $props();
</script>

<!-- En-tête de colonne triable. L'élément <th> reste dans le parent (aria-sort, classes de colonne). -->
<button type="button" class={["sb", active && "sb--on"]} onclick={onsort} aria-label={`Trier par ${label}`}>
  {label}
  <span class={["sb-icon", !active && "sb-icon--idle"]} aria-hidden="true">
    {#if !active}<ArrowUpDown class="ico-sm" />{:else if dir === "asc"}<ArrowUp class="ico-sm" />{:else}<ArrowDown class="ico-sm" />{/if}
  </span>
</button>

<style>
  .sb {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    padding: 0;
    font: inherit;
    color: inherit;
    white-space: nowrap;
    background: transparent;
    border: 0;
    cursor: pointer;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .sb:hover, .sb--on { color: var(--color-text); }
  .sb-icon { display: inline-flex; }
  .sb-icon--idle { opacity: 0.45; }
</style>
