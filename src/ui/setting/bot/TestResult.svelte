<!-- TestResult.svelte — résultat du dernier test Discord `key` (réussi, échec, en cours) ; sans test, le contenu fourni (aide du champ). -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { CircleCheck, CircleX } from "@lucide/svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";
  import { tidyResult } from "./botHelpers";

  let { diag, key, children }: { diag: BotDiagnostic; key: string; children?: Snippet } = $props();
  const ok = $derived(diag.results[key]);
</script>

<div class={["tr", ok === true && "tr--ok", ok === false && "tr--ko"]} role="status">
  {#if diag.busyKey === key}Test en cours…
  {:else if ok !== undefined}
    {#if ok}<CircleCheck class="ico-sm" aria-hidden="true" />{:else}<CircleX class="ico-sm" aria-hidden="true" />{/if}
    <span>{tidyResult(diag.messages[key] || (ok ? "Réussi" : "Échec"))}</span>
  {:else}{@render children?.()}{/if}
</div>

<style>
  .tr { display: flex; align-items: flex-start; gap: var(--sp-3); min-width: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
  .tr:empty { display: none; }
  .tr :global(svg) { flex: none; margin-top: var(--sp-1); }
  .tr--ok { color: var(--color-success); }
  .tr--ko { color: var(--color-danger); }
</style>
