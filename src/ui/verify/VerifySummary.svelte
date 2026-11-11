<!--
  Résumé de fin d'encodage : nombre de fichiers OK / avertissement / échec.
  Rien n'est rendu quand la vérification était désactivée (aucun rapport).
  Usage : <VerifySummary results={summary.files} />
-->
<script lang="ts">
  import { Button } from "#components/base";
  import type { FileResult } from "#lib/stores/types";
  import { summarizeVerify } from "#lib/stores/encoding/verify";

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
        <Button variant="ghost" size="sm" class="chip chip--{status}" title="{tip} — cliquer pour voir le rapport" onclick={() => onopen(status)}>{text}</Button>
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
  .vsummary { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
  .title { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Décompte par état : texte de la couleur de l'état, sans pastille ni fond teinté. */
  .chip { font-size: var(--fs-xs); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1; }
  .vsummary :global(.btn.chip) { min-height: 0; padding: 0 var(--sp-2); }
  .chip--ok      { color: var(--color-success); }
  .chip--warning { color: var(--color-warning); }
  .chip--failed  { color: var(--color-danger); }
</style>
