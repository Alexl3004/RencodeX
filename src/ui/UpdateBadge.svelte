<!--
  UpdateBadge.svelte — pastille « Mise à jour » (barre de titre, à gauche de Logs) : visible tant qu'une nouvelle version est
  disponible. Remplace l'ancienne notification : discrète, permanente, jamais bloquante. Un clic ouvre Aide › À propos, où
  l'installation se fait à la demande (l'app n'installe jamais rien toute seule).
-->
<script lang="ts">
  import { CircleArrowUp } from "@lucide/svelte";
  import { Button } from "$components/base";
  import { about } from "$lib/stores/app/about.svelte";
  import { windows } from "$lib/stores/app/windows.svelte";

  const available = $derived(about.status === "available");
  const label = $derived(about.latestVersion ? `Mise à jour disponible : v${about.latestVersion}` : "Mise à jour disponible");
</script>

{#if available}
  <Button
    variant="ghost"
    size="sm"
    class="update-badge"
    title={`${label} — cliquer pour voir les détails et installer`}
    aria-label={label}
    onclick={() => void windows.open({ id: "help-about" })}
  >
    <CircleArrowUp class="update-badge-icon" aria-hidden="true" />
    <span class="update-badge-label">Mise à jour{about.latestVersion ? ` v${about.latestVersion}` : ""}</span>
  </Button>
{/if}

<style>
  :global(.update-badge) {
    min-height: 28px;
    padding: 0 10px;
    border-color: transparent;
    border-radius: var(--r-card);
    font-size: var(--fs-sm);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
  }
  :global(.update-badge:hover) { background: color-mix(in srgb, var(--color-accent) 22%, transparent); }
  :global(.update-badge-icon) { width: 14px; height: 14px; flex-shrink: 0; }
  .update-badge-label { line-height: 1; white-space: nowrap; font-weight: 600; }
</style>
