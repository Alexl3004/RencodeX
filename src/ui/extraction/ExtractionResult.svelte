<!-- ExtractionResult — bilan d'un lot d'extraction. -->
<script lang="ts">
  import { Button } from "#components/base";
  import { Check, CircleCheck, TriangleAlert, FolderOpen, Copy, RotateCcw } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { formatElapsed, summaryText } from "#lib/stores/extraction/extractionModel";
  import { appLog, appLogFail } from "#lib/stores/app/appLog";

  const s = $derived(extraction.summary);
  const okPaths = $derived((s?.results ?? []).filter((r) => r.status === "ok").map((r) => r.out_path));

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
    <div class="actions">
      {#if okPaths.length > 0}
        <Button onclick={() => extraction.reveal(okPaths[0])}>
          <FolderOpen class="ico" /> Ouvrir le dossier
        </Button>
        <Button onclick={copyPaths}>
          {#if copied}<Check class="ico" /> Copié{:else}<Copy class="ico" /> Copier les chemins{/if}
        </Button>
      {/if}
      {#if s.errors > 0}
        <Button variant="warn" onclick={() => extraction.retryFailed()}>
          <RotateCcw class="ico" /> Réessayer les échecs
        </Button>
      {/if}
    </div>
  </section>
{/if}

<style>
  /* Résultat : un groupe neutre (couche 2) ; seule l'icône porte la couleur de l'état. */
  .result { border: 1px solid var(--color-border); background: var(--color-layer-2); border-radius: var(--r-card); padding: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-4); }
  .head { display: flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-sm); color: var(--color-text); }
  .head strong { font-weight: 600; }
  .head :global(svg) { color: var(--color-success); }
  .result--warn .head :global(svg) { color: var(--color-warning); }
  .time { margin-left: auto; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
</style>
