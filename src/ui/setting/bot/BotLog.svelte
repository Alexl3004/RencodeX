<!-- BotLog.svelte — rubrique « Journal du bot » : filtre, copie, export, effacement, puis les événements (récent en tête). -->
<script lang="ts">
  import { Button } from "#components/base";
  import type { BotLog } from "./botLogStore.svelte";

  let { log }: { log: BotLog } = $props();
</script>

{#if log.entries.length === 0}
  <p class="lg-empty">Rien pour l'instant.</p>
{:else}
  <div class="lg-bar">
    <div role="group" aria-label="Filtrer le journal">
      <Button variant="ghost" size="sm" aria-pressed={log.filter === "all"} onclick={() => (log.filter = "all")}>Tout</Button>
      <Button variant="ghost" size="sm" aria-pressed={log.filter === "error"} onclick={() => (log.filter = "error")}>Erreurs{log.errorCount > 0 ? ` (${log.errorCount})` : ""}</Button>
    </div>
    <div>
      <Button variant="ghost" size="sm" onclick={() => log.copy()}>Copier</Button>
      <Button variant="ghost" size="sm" onclick={() => log.exportFile()}>Exporter</Button>
      <Button variant="ghost" size="sm" onclick={() => log.clear()}>Effacer</Button>
    </div>
  </div>
  {#if log.visible.length === 0}
    <p class="lg-empty">Aucune erreur dans le journal.</p>
  {:else}
    <div class="lg-list" role="log" aria-label="Journal du bot Discord">
      {#each log.visible as entry (entry.id)}
        <span class="lg-time">{entry.time}</span><span class={["lg-msg", `lg-msg--${entry.type}`]}>{entry.msg}</span>
      {/each}
    </div>
  {/if}
{/if}

<style>
  .lg-bar { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--sp-2); }
  .lg-bar > div { display: flex; gap: var(--sp-1); }
  .lg-bar :global(.btn) { font-weight: 400; }
  .lg-empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .lg-list { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-2) var(--sp-5); max-height: 240px; overflow-y: auto; font-size: var(--fs-xs); line-height: 1.42; }
  .lg-time { font-family: var(--font-mono), monospace; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .lg-msg { color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .lg-msg--error { color: var(--color-danger); }
  .lg-msg--success { color: var(--color-success); }
</style>
