<!-- BotLog.svelte — onglet « Journal » : les événements (récent en tête, identiques regroupés), filtre, copie, export, effacement. -->
<script lang="ts">
  import { Button } from "#components/base";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import { groupLog } from "./botModel";
  import type { BotLog } from "./botLogStore.svelte";

  let { log }: { log: BotLog } = $props();
  const rows = $derived(groupLog(log.visible));
  const empty = $derived(log.entries.length === 0);
</script>

<ServiceGrid cols="stack">
<ServicePanel title="Journal" note="Les lignes identiques qui se suivent sont regroupées">
  {#snippet actions()}
    <label class="lg-only"><input type="checkbox" checked={log.filter === "error"} onchange={(e) => (log.filter = e.currentTarget.checked ? "error" : "all")} />Erreurs seulement{log.errorCount > 0 ? ` (${log.errorCount})` : ""}</label>
  {/snippet}
  <div class="lg" role="log" aria-label="Journal du bot Discord">
    {#each rows as { entry, count, since } (entry.id)}
      <span class="lg-time">{entry.time}</span><span class={["lg-msg", `lg-msg--${entry.type}`]}>{entry.msg}</span><span class="lg-rep">{count > 1 ? `${count} fois depuis ${since}` : ""}</span>
    {:else}
      <p>{empty ? "Rien pour l'instant." : "Aucune erreur dans le journal."}</p>
    {/each}
  </div>
  <ServiceFoot>
    <Button variant="secondary" disabled={empty} onclick={() => log.copy()}>Copier</Button>
    <Button variant="secondary" disabled={empty} onclick={() => log.exportFile()}>Exporter…</Button>
    <Button variant="danger" disabled={empty} onclick={() => log.clear()}>Effacer</Button>
  </ServiceFoot>
</ServicePanel>
</ServiceGrid>

<style>
  .lg {
    flex: 1 1 calc(var(--ctl-h-lg) * 6); min-height: calc(var(--ctl-h-lg) * 6); height: 0; overflow-y: auto; align-content: start;
    display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--sp-3) var(--sp-5); margin: var(--sp-4) 0 var(--sp-5); padding: var(--sp-5) var(--sp-6);
    border-radius: var(--r-card); background: var(--color-layer-0); font-size: var(--fs-xs); line-height: 1.42;
  }
  .lg p { grid-column: 1 / -1; margin: 0; color: var(--color-subtext); }
  .lg-time { font-family: var(--font-mono), monospace; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .lg-rep { color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .lg-only { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }
  .lg-msg { color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .lg-msg--error { color: var(--color-danger); }
  .lg-msg--success { color: var(--color-success); }
</style>
