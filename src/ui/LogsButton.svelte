<!--
  LogsButton.svelte — bouton « Logs » : ouvre / ferme la fenêtre Logs et porte le badge d'erreurs + avertissements.
  Le badge est visible en permanence, fenêtre ouverte ou non. Monté dans la barre d'état du bas (ProgressStrip) en
  variante `compact` : segment plat pleine hauteur (28 px), comme les autres éléments de la barre.
-->
<script lang="ts">
  import { Terminal } from "@lucide/svelte";
  import { Button } from "#components/base";
  import Num from "./Num.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { logsButtonView } from "#lib/stores/app/logsModel";
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";

  let { compact = false }: { compact?: boolean } = $props();

  const view = $derived(logsButtonView(encoder.logs));
  const active = $derived(windows.isOpen("logs"));

  function toggle() {
    if (active) void windows.requestClose("logs");
    else void windows.open({ id: "logs" }); // flotte par-dessus la section affichée, sans la remplacer
  }
</script>

<Button
  variant="ghost"
  size="sm"
  class={compact ? "logs-btn logs-btn--compact" : "logs-btn"}
  data-tour="logs"
  aria-pressed={active}
  aria-label={view.ariaLabel}
  title={withShortcut("Logs", "goto-logs")}
  onclick={toggle}
>
  <Terminal class="logs-icon" aria-hidden="true" />
  <span class="logs-label">Logs</span>
  {#if view.showBadge}<span class="logs-badge" aria-hidden="true"><Num value={view.count} /></span>{/if}
</Button>

<style>
  :global(.logs-btn) {
    position: relative;
    min-height: 28px;
    padding: 0 10px;
    border-color: transparent;
    border-radius: var(--r-ctl);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
  }
  /* Survol et état ouvert : les voiles communs (--hover-veil / --pressed-veil), comme les autres boutons bascule. */
  :global(.logs-btn:hover) { background: var(--hover-veil); color: var(--color-text); }
  :global(.logs-btn[aria-pressed="true"]) { background: var(--pressed-veil); color: var(--color-text); }
  /* Barre d'état : plat, pleine hauteur, sans arrondi ; double classe = prioritaire sur .logs-btn. */
  :global(.logs-btn.logs-btn--compact) {
    height: 100%;
    min-height: 0;
    padding: 0 8px;
    border-radius: 0;
    font-size: var(--fs-xs);
  }
  :global(.logs-btn--compact .logs-icon) { width: 12px; height: 12px; }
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
