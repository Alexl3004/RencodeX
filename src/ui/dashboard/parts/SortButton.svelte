<script lang="ts">
  import { ArrowUp, ArrowDown, ArrowUpDown } from "@lucide/svelte";
  import { Button } from "#components/base";

  interface Props {
    label: string;
    active: boolean;
    dir: "asc" | "desc";
    onsort: () => void;
  }

  let { label, active, dir, onsort }: Props = $props();
</script>

<!-- En-tête de colonne triable. L'élément <th> reste dans le parent (aria-sort, classes de colonne). -->
<Button variant="bare" class="sb {active ? 'sb--on' : ''}" onclick={onsort} aria-label={`Trier par ${label}`}>
  {label}
  <span class={["sb-icon", !active && "sb-icon--idle"]} aria-hidden="true">
    {#if !active}<ArrowUpDown class="ico-sm" />{:else if dir === "asc"}<ArrowUp class="ico-sm" />{:else}<ArrowDown class="ico-sm" />{/if}
  </span>
</Button>

<style>
  /* Le bouton est rendu par <Button> : ses classes se ciblent en :global (préfixe .btn-bare pour rester local). */
  :global(.btn-bare.sb) {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    white-space: nowrap;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  :global(.btn-bare.sb:hover), :global(.btn-bare.sb--on) { color: var(--color-text); }
  .sb-icon { display: inline-flex; }
  .sb-icon--idle { opacity: 0.45; }
</style>
