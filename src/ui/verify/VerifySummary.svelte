<!--
  Résumé de fin d'encodage : nombre de fichiers OK / avertissement / échec.
  Rien n'est rendu quand la vérification était désactivée (aucun rapport).
  Usage : <VerifySummary results={summary.files} />
-->
<script lang="ts">
  import type { FileResult } from "$lib/stores/types";
  import { summarizeVerify } from "$lib/stores/encoding/verify";

  interface Props {
    results: readonly FileResult[];
    /** Fourni = les pastilles deviennent des boutons qui ouvrent le rapport du premier fichier de ce statut. */
    onopen?: (status: "ok" | "warning" | "failed") => void;
  }
  let { results, onopen }: Props = $props();

  const counts = $derived(summarizeVerify(results));
</script>

{#if counts.total > 0}
  <div class="vsummary" role="group" aria-label="Résumé de la vérification">
    <span class="title">Vérification</span>
    {#snippet chip(status: "ok" | "warning" | "failed", text: string, tip: string)}
      {#if onopen}
        <button type="button" class="chip chip--{status} chip--btn" title="{tip} — cliquer pour voir le rapport" onclick={() => onopen(status)}>{text}</button>
      {:else}
        <span class="chip chip--{status}" title={tip}>{text}</span>
      {/if}
    {/snippet}
    {@render chip("ok", `✓ ${counts.ok} OK`, "Fichiers vérifiés sans anomalie")}
    {#if counts.warning > 0}
      {@render chip("warning", `! ${counts.warning} avertissement${counts.warning > 1 ? "s" : ""}`, "Fichiers à contrôler")}
    {/if}
    {#if counts.failed > 0}
      {@render chip("failed", `✕ ${counts.failed} échec${counts.failed > 1 ? "s" : ""}`, "Fichiers défectueux")}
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
  .chip--btn { cursor: pointer; font: inherit; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; line-height: 1; }
  .chip--btn:hover { filter: brightness(1.25); }
  .chip--btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .chip--ok      { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 11%, transparent); border-color: color-mix(in srgb, var(--color-success) 25%, transparent); }
  .chip--warning { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .chip--failed  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 11%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 25%, transparent); }
</style>
