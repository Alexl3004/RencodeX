<!--
  Résumé de fin d'encodage : nombre de fichiers OK / avertissement / échec.
  Rien n'est rendu quand la vérification était désactivée (aucun rapport).
  Usage : <VerifySummary results={summary.files} />
-->
<script lang="ts">
  import type { FileResult } from "$lib/stores/types";
  import { summarizeVerify } from "$lib/stores/encoding/verify";

  interface Props { results: readonly FileResult[] }
  let { results }: Props = $props();

  const counts = $derived(summarizeVerify(results));
</script>

{#if counts.total > 0}
  <div class="vsummary" role="group" aria-label="Résumé de la vérification">
    <span class="title">Vérification</span>
    <span class="chip chip--ok" title="Fichiers vérifiés sans anomalie">✓ {counts.ok} OK</span>
    {#if counts.warning > 0}
      <span class="chip chip--warning" title="Fichiers à contrôler">! {counts.warning} avertissement{counts.warning > 1 ? "s" : ""}</span>
    {/if}
    {#if counts.failed > 0}
      <span class="chip chip--failed" title="Fichiers défectueux">✕ {counts.failed} échec{counts.failed > 1 ? "s" : ""}</span>
    {/if}
  </div>
{/if}

<style>
  .vsummary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .title { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .chip {
    padding: 3px 8px; border-radius: var(--radius-full, 999px); border: 1px solid transparent;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; line-height: 1;
  }
  .chip--ok      { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 11%, transparent); border-color: color-mix(in srgb, var(--color-success) 25%, transparent); }
  .chip--warning { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .chip--failed  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 11%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 25%, transparent); }
</style>
