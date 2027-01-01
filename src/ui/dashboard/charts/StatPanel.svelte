<!-- StatPanel.svelte — panneau de statistiques : <ServicePanel> avec une précision sous le titre (`sub`) ou des actions à droite. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";

  let { title, sub, actions, children }: { title: string; sub?: string; actions?: Snippet; children: Snippet } = $props();
</script>

<ServicePanel {title} note={sub} {actions}>
  {#if sub}<div class="gap"></div>{/if}
  {@render children()}
</ServicePanel>

<style>
  .gap { flex: none; height: var(--sp-4); }
</style>
