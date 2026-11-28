<script lang="ts">
  import { Activity, Copy, Download } from "@lucide/svelte";
  import BotCollapsible from "./BotCollapsible.svelte";
  import { Button } from "#components/base";
  import type { BotLog } from "./botLogStore.svelte";

  let { log }: { log: BotLog } = $props();

  const label = $derived(
    log.entries.length === 0
      ? "Journal"
      : log.filter === "error"
        ? `Journal (${log.visible.length}/${log.entries.length})`
        : `Journal (${log.entries.length})`,
  );
</script>

<BotCollapsible icon={Activity} {label} wide bind:open={log.open}>
  <div class="log-body" aria-live="polite" aria-label="Journal du bot Discord">
    {#if log.entries.length > 0}
      <div class="log-filter" role="group" aria-label="Filtrer le journal">
        <Button variant="ghost" size="sm" class="log-btn" aria-pressed={log.filter === "all"} onclick={() => (log.filter = "all")}>Tout</Button>
        <Button variant="ghost" size="sm" class="log-btn" aria-pressed={log.filter === "error"} onclick={() => (log.filter = "error")}>
          Erreurs{log.errorCount > 0 ? ` (${log.errorCount})` : ""}
        </Button>
      </div>
    {/if}

    {#if log.entries.length === 0}
      <span class="log-empty">Aucun événement.</span>
    {:else if log.visible.length === 0}
      <span class="log-empty">Aucune erreur dans le journal.</span>
    {:else}
      {#each log.visible as entry (entry.id)}
        <div class="log-entry log-entry--{entry.type}">
          <span class="log-time">{entry.time}</span>
          <span class="log-msg">{entry.msg}</span>
        </div>
      {/each}
    {/if}

    {#if log.entries.length > 0}
      <div class="log-actions">
        <Button variant="ghost" size="sm" class="log-btn" onclick={() => log.copy()}><Copy class="ico" aria-hidden="true" /> Copier</Button>
        <Button variant="ghost" size="sm" class="log-btn" onclick={() => log.exportFile()}><Download class="ico" aria-hidden="true" /> Exporter</Button>
        <Button variant="ghost" size="sm" class="log-btn" onclick={() => log.clear()}>Effacer</Button>
      </div>
    {/if}
  </div>
</BotCollapsible>
