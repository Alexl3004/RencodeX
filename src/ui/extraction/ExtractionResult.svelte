<!-- ExtractionResult — bilan d'un lot d'extraction : une ligne d'état (icône colorée, résumé, durée) puis les actions,
     posées à plat en tête du panneau, au-dessus de la liste des pistes. -->
<script lang="ts">
  import { Button } from "#components/base";
  import { Check, CircleCheck, TriangleAlert, FolderOpen, Copy, RotateCcw } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { formatElapsed, summaryText } from "#lib/stores/extraction/extractionModel";
  import { appLog, appLogFail } from "#lib/stores/app/appLog";

  const s = $derived(extraction.summary);
  // Archive : un seul chemin (toutes les pistes « ok » pointent dessus).
  const okPaths = $derived(s?.zip_path ? [s.zip_path] : (s?.results ?? []).filter((r) => r.status === "ok").map((r) => r.out_path));

  // Confirmation en place : « Copié » + ✓ pendant 1,2 s (même grammaire que les autres boutons « Copier »).
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(copyTimer));

  async function copyPaths() {
    try {
      await navigator.clipboard.writeText(okPaths.join("\n"));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
      appLog(`${okPaths.length} chemin${okPaths.length > 1 ? "s" : ""} copié${okPaths.length > 1 ? "s" : ""}`, "info");
    } catch (e) {
      appLogFail(e, "Copie impossible");
    }
  }
</script>

{#if s}
  <section class="result" class:result--warn={s.errors > 0 || s.cancelled} aria-label="Résultat de l'extraction">
    <div class="head">
      {#if s.errors > 0 || s.cancelled}<TriangleAlert class="ico" aria-hidden="true" />{:else}<CircleCheck class="ico" aria-hidden="true" />{/if}
      <strong>{summaryText(s)}</strong>
      <span class="time">{formatElapsed(s.elapsed_ms)}</span>
    </div>
    {#if s.zip_path}<p class="sub" title={s.zip_path}>Archive : {s.zip_path.split(/[\\/]/).pop()}</p>{/if}
    {#if s.zip_error}<p class="sub sub--warn">Archive non créée, fichiers laissés en place : {s.zip_error}</p>{/if}
    <div class="actions">
      {#if okPaths.length > 0}
        <Button size="sm" onclick={() => extraction.reveal(okPaths[0])}>
          <FolderOpen class="ico" /> Ouvrir le dossier
        </Button>
        <Button size="sm" onclick={copyPaths}>
          {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}<Copy class="ico" /> {s.zip_path ? "Copier le chemin" : "Copier les chemins"}{/if}
        </Button>
      {/if}
      {#if s.errors > 0}
        <Button size="sm" variant="warn" onclick={() => extraction.retryFailed()}>
          <RotateCcw class="ico" /> Réessayer les échecs
        </Button>
      {/if}
    </div>
  </section>
{/if}

<style>
  /* À plat (pas de carte) : seule l'icône porte la couleur de l'état ; filet en bas comme la ligne « Sortie ». */
  .result { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .head { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }
  .head strong { font-weight: 600; }
  .head :global(svg) { flex: none; color: var(--color-success); }
  .result--warn .head :global(svg) { color: var(--color-warning); }
  .time { margin-left: auto; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .sub { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sub--warn { color: var(--color-warning); white-space: normal; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
</style>
