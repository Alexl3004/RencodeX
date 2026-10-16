<script lang="ts">
  import { Activity, Copy, Download } from "@lucide/svelte";
  import BotCollapsible from "./BotCollapsible.svelte";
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

<BotCollapsible icon={Activity} {label} bind:open={log.open}>
  <div class="log-body" aria-live="polite" aria-label="Journal du bot Discord">
    {#if log.entries.length > 0}
      <div class="log-filter" role="group" aria-label="Filtrer le journal">
        <button type="button" class="log-clear" class:log-filter--on={log.filter === "all"}
          aria-pressed={log.filter === "all"} onclick={() => (log.filter = "all")}>Tout</button>
        <button type="button" class="log-clear" class:log-filter--on={log.filter === "error"}
          aria-pressed={log.filter === "error"} onclick={() => (log.filter = "error")}>
          Erreurs{log.errorCount > 0 ? ` (${log.errorCount})` : ""}
        </button>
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
        <button onclick={() => log.copy()} class="log-clear" type="button">
          <Copy class="w-3 h-3" /> Copier
        </button>
        <button onclick={() => log.exportFile()} class="log-clear" type="button">
          <Download class="w-3 h-3" /> Exporter
        </button>
        <button onclick={() => log.clear()} class="log-clear" type="button">Effacer</button>
      </div>
    {/if}
  </div>
</BotCollapsible>
