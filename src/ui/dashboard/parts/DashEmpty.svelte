<!--
  DashEmpty — état vide / chargement des fenêtres Statistiques : EmptyState « zone », sans icône.
  `label` = titre (sinon `sub` sert de titre). `loading` : rien pendant 200 ms, puis « Chargement… ».
-->
<script lang="ts">
  import { EmptyState } from "$components/base";

  interface Props {
    label?: string;
    sub?: string;
    action?: { label: string; onClick: () => void };
    loading?: boolean;
  }

  let { label, sub, action, loading = false }: Props = $props();
</script>

{#if loading}
  <EmptyState variant="zone" title="Chargement…" busy delay={200} />
{:else}
  <EmptyState variant="zone" title={label ?? sub ?? ""} description={label ? sub : undefined} {action} />
{/if}
