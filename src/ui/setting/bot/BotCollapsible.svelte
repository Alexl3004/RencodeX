<script lang="ts">
  import type { Component, Snippet } from "svelte";
  import { ChevronDown } from "@lucide/svelte";
  import { Button, SettingGroup } from "#components/base";
  import { inSettingNav } from "#lib/ui/settingNav.svelte";
  import { slide, fade } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { motionMs, motionReduced } from "#lib/motion";

  let { icon: Icon, label, open = $bindable(false), wide = false, children }: {
    icon: Component<any>;
    label: string;
    open?: boolean;
    /** Dans la grille de la page : carte sur toute la largeur (journal). */
    wide?: boolean;
    children: Snippet;
  } = $props();

  // Page à navigation : le bloc est une section à part entière, affiché déplié (le choisir dans la liste suffit).
  const flat = inSettingNav();
</script>

{#if flat}
<SettingGroup title={label} boxed {wide} padded>{@render children()}</SettingGroup>
{:else}
<div class="commands-section">
  <Button variant="ghost" class="commands-toggle" onclick={() => (open = !open)} aria-expanded={open}>
    <Icon class="ico-sm text-subtext" aria-hidden="true" />
    <span class="commands-toggle-label">{label}</span>
    <!-- Une seule icône qui pivote : plus lisible qu'un changement brusque de chevron. -->
    <ChevronDown class="ico-sm chev ml-auto {open ? '' : 'chev--closed'} text-subtext" aria-hidden="true" />
  </Button>

  {#if open}
    <div transition:slide={{ duration: motionMs(motionReduced() ? 0 : 200), easing: cubicOut }}>
      <div in:fade={{ duration: motionMs(160), delay: motionMs(40) }}>
        {@render children()}
      </div>
    </div>
  {/if}
</div>
{/if}

<style>
  :global(.commands-toggle .chev) { transition: transform calc(0.2s * var(--motion-scale, 1)) cubic-bezier(0.22, 1, 0.36, 1); }
  :global(.commands-toggle .chev--closed) { transform: rotate(-90deg); }
</style>
