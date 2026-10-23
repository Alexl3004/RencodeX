<!--
  EmptyState — état vide de l'inspecteur : UNE ligne grise en haut à gauche (style Explorateur),
  sans icône ni centrage. Description et action restent optionnelles. Le vide de la TABLE
  (`ui/fileTable/EmptyState.svelte`, grand format avec bouton d'ajout) reste distinct.
-->
<script lang="ts">
  import Button from "./Button.svelte";

  interface Props {
    title: string;
    description?: string;
    action?: { label: string; onClick: () => void };
  }

  let { title, description, action }: Props = $props();
</script>

<div class="flex flex-col items-start gap-1 px-3 py-2" role="status">
  <p class="m-0 text-subtext text-meta">{title}</p>
  {#if description}<p class="m-0 text-subtext2 text-meta">{description}</p>{/if}
  {#if action}<Button size="sm" variant="ghost" onclick={action.onClick}>{action.label}</Button>{/if}
</div>
