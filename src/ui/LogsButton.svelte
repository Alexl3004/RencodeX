<!--
  LogsButton.svelte — bouton « Logs » (à droite de la barre de titre) : ouvre / ferme la fenêtre Logs et porte le badge
  d'erreurs + avertissements. Le badge est visible en permanence, fenêtre ouverte ou non.
-->
<script lang="ts">
  import { Terminal } from "@lucide/svelte";
  import { Button } from "$components/base";
  import Num from "./Num.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { windows } from "$lib/stores/app/windows.svelte";
  import { withShortcut } from "$lib/stores/prefs/shortcuts.store.svelte";

  const count = $derived(encoder.logs.filter((e) => e.level === "error" || e.level === "warn").length);
  const active = $derived(windows.isOpen("logs"));

  function toggle() {
    if (active) void windows.requestClose("logs");
    else windows.open({ id: "logs" });
  }
</script>

<Button
  variant="ghost"
  size="sm"
  class="logs-btn"
  data-tour="tab-logs"
  aria-pressed={active}
  aria-label={count > 0 ? `Logs, ${count} alertes` : "Logs"}
  title={withShortcut("Logs", "goto-logs")}
  onclick={toggle}
>
  <Terminal class="logs-icon" aria-hidden="true" />
  <span class="logs-label">Logs</span>
  {#if count > 0}<span class="logs-badge" aria-hidden="true"><Num value={count} /></span>{/if}
</Button>

<style>
  :global(.logs-btn) {
    position: relative;
    min-height: 28px;
    padding: 0 10px;
    border-color: transparent;
    border-radius: var(--r-card);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
  }
  :global(.logs-btn:hover),
  :global(.logs-btn[aria-pressed="true"]) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--color-text);
  }
  :global(.logs-btn:focus-visible) { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  :global(.logs-icon) { width: 14px; height: 14px; flex-shrink: 0; }
  .logs-label { line-height: 1; white-space: nowrap; }
  .logs-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 999px;
    background: var(--color-danger);
    color: var(--color-on-danger);
    font-size: var(--fs-2xs);
    font-weight: 700;
    font-family: var(--font-mono), monospace;
    line-height: 1;
  }
</style>
