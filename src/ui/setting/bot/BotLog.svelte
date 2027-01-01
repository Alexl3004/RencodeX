<!-- BotLog.svelte — panneau « Journal » : filtre, copie, export, effacement, puis les événements (récent en tête). -->
<script lang="ts">
  import { Button } from "#components/base";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import type { BotLog } from "./botLogStore.svelte";

  let { log }: { log: BotLog } = $props();
  const empty = $derived(log.entries.length === 0);
</script>

<ServicePanel title="Journal">
  {#snippet actions()}
    <Button variant="ghost" size="sm" aria-pressed={log.filter === "error"} onclick={() => (log.filter = log.filter === "error" ? "all" : "error")}
      title="N'afficher que les erreurs">Erreurs{log.errorCount > 0 ? ` (${log.errorCount})` : ""}</Button>
    <Button variant="ghost" size="sm" disabled={empty} onclick={() => log.copy()}>Copier</Button>
    <Button variant="ghost" size="sm" disabled={empty} onclick={() => log.exportFile()}>Exporter</Button>
    <Button variant="ghost" size="sm" disabled={empty} onclick={() => log.clear()}>Effacer</Button>
  {/snippet}
  <div class="lg" role="log" aria-label="Journal du bot Discord">
    {#each log.visible as entry (entry.id)}
      <span class="lg-time">{entry.time}</span><span class={["lg-msg", `lg-msg--${entry.type}`]}>{entry.msg}</span>
    {:else}
      <p>{empty ? "Rien pour l'instant." : "Aucune erreur dans le journal."}</p>
    {/each}
  </div>
</ServicePanel>

<style>
  .lg {
    flex: 1 1 calc(var(--ctl-h-lg) * 6); min-height: calc(var(--ctl-h-lg) * 6); height: 0; overflow-y: auto; align-content: start;
    display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-3) var(--sp-5); padding: var(--sp-5) var(--sp-6);
    border-radius: var(--r-card); background: var(--color-layer-0); font-size: var(--fs-xs); line-height: 1.42;
  }
  .lg p { grid-column: 1 / -1; margin: 0; color: var(--color-subtext); }
  .lg-time { font-family: var(--font-mono), monospace; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .lg-msg { color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .lg-msg--error { color: var(--color-danger); }
  .lg-msg--success { color: var(--color-success); }
</style>
