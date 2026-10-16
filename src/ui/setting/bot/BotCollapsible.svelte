<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { ChevronDown, ChevronRight } from "@lucide/svelte";

  let { icon: Icon, label, open = $bindable(false), children }: {
    icon: Component<any>;
    label: string;
    open?: boolean;
    children: Snippet;
  } = $props();
</script>

<div class="commands-section">
  <button
    class="commands-toggle"
    onclick={() => (open = !open)}
    aria-expanded={open}
    type="button"
  >
    <Icon class="w-3.5 h-3.5" style="color: var(--color-accent)" />
    <span class="commands-toggle-label">{label}</span>
    {#if open}
      <ChevronDown class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
    {:else}
      <ChevronRight class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
    {/if}
  </button>

  {#if open}
    {@render children()}
  {/if}
</div>
