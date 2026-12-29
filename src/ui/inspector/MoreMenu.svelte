<!--
  MoreMenu — bouton « ••• » d'un onglet de l'inspecteur et son menu : les actions qui servent rarement. `null` dans `items` = séparateur.
-->
<script lang="ts">
  import { Ellipsis } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";

  export interface MoreItem { label: string; onclick: () => void; disabled?: boolean; title?: string; checked?: boolean; danger?: boolean }

  let { label, items, disabled = false }: { label: string; items: readonly (MoreItem | null)[]; disabled?: boolean } = $props();

  let menu = $state<{ x: number; y: number } | null>(null);
  function toggle(e: MouseEvent) {
    if (menu) { menu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.right, y: r.bottom + 2 };
  }
</script>

<Button variant="ghost" size="sm" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={menu !== null} {disabled} onclick={toggle}>
  <Ellipsis class="ico" aria-hidden="true" />
</Button>
{#if menu}
  <Menu x={menu.x} y={menu.y} alignEnd {label} onclose={() => (menu = null)}>
    {#each items as it, i (it?.label ?? i)}
      {#if it}
        <MenuItem danger={it.danger} checked={it.checked} disabled={it.disabled} title={it.title} onclick={() => { menu = null; it.onclick(); }}>{it.label}</MenuItem>
      {:else}<MenuSeparator />{/if}
    {/each}
  </Menu>
{/if}
