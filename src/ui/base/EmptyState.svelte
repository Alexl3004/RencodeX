<!--
  EmptyState — état vide centré (icône Lucide, titre, description, action secondaire). Lot E1.
  Utilisé par l'inspecteur (aucune sélection, fichier non prêt, onglet sans contenu). Le vide de la TABLE
  (`ui/fileTable/EmptyState.svelte`, grand format avec bouton d'ajout) reste distinct : autre gabarit.
-->
<script lang="ts">
  import type { Component } from "svelte";
  import Button from "./Button.svelte";

  interface Props {
    icon: Component<{ size?: number; "aria-hidden"?: "true" }>;
    title: string;
    description?: string;
    action?: { label: string; onClick: () => void };
  }

  let { icon: Icon, title, description, action }: Props = $props();
</script>

<div class="flex h-full min-h-32 flex-col items-center justify-center gap-2 p-4 text-center" role="status">
  <Icon size={28} aria-hidden="true" />
  <p class="text-subtext text-body">{title}</p>
  {#if description}<p class="text-subtext text-meta">{description}</p>{/if}
  {#if action}<Button size="sm" variant="ghost" onclick={action.onClick}>{action.label}</Button>{/if}
</div>

<style>
  /* Icône discrète : même teinte que le texte secondaire (pas d'accent). */
  div :global(svg) { color: var(--color-subtext); flex-shrink: 0; }
</style>
