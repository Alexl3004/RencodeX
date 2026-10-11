<!-- ExtractionResult — bilan d'un lot d'extraction. -->
<script lang="ts">
  import { CircleCheck, TriangleAlert, FolderOpen, Copy, RotateCcw } from "@lucide/svelte";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import { formatElapsed, summaryText } from "$lib/stores/extraction/extractionModel";
  import { toasts } from "$lib/stores/app/toasts.svelte";

  const s = $derived(extraction.summary);
  const okPaths = $derived((s?.results ?? []).filter((r) => r.status === "ok").map((r) => r.out_path));

  async function copyPaths() {
    try {
      await navigator.clipboard.writeText(okPaths.join("\n"));
      toasts.info(`${okPaths.length} chemin${okPaths.length > 1 ? "s" : ""} copié${okPaths.length > 1 ? "s" : ""}`);
    } catch (e) {
      toasts.fail(e, { title: "Copie impossible" });
    }
  }
</script>

{#if s}
  <section class="result" class:result--warn={s.errors > 0 || s.cancelled} aria-label="Résultat de l'extraction">
    <div class="head">
      {#if s.errors > 0 || s.cancelled}<TriangleAlert class="w-4 h-4" />{:else}<CircleCheck class="w-4 h-4" />{/if}
      <strong>{summaryText(s)}</strong>
      <span class="time">{formatElapsed(s.elapsed_ms)}</span>
    </div>
    <div class="actions">
      {#if okPaths.length > 0}
        <button type="button" class="btn" onclick={() => extraction.reveal(okPaths[0])}>
          <FolderOpen class="w-3.5 h-3.5" /> Ouvrir le dossier
        </button>
        <button type="button" class="btn" onclick={copyPaths}>
          <Copy class="w-3.5 h-3.5" /> Copier les chemins
        </button>
      {/if}
      {#if s.errors > 0}
        <button type="button" class="btn btn--warn" onclick={() => extraction.retryFailed()}>
          <RotateCcw class="w-3.5 h-3.5" /> Réessayer les échecs
        </button>
      {/if}
    </div>
  </section>
{/if}

<style>
  .result { border: 1px solid color-mix(in srgb, var(--color-success) 50%, var(--color-border)); background: color-mix(in srgb, var(--color-success) 8%, var(--color-surface)); border-radius: var(--radius-sm); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .result--warn { border-color: color-mix(in srgb, var(--color-warning) 55%, var(--color-border)); background: color-mix(in srgb, var(--color-warning) 9%, var(--color-surface)); }
  .head { display: flex; align-items: center; gap: 8px; font-size: var(--fs-sm); color: var(--color-text); }
  .head :global(svg) { color: var(--color-success); }
  .result--warn .head :global(svg) { color: var(--color-warning); }
  .time { margin-left: auto; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-text); font-size: var(--fs-xs); cursor: pointer; }
  .btn:hover { border-color: var(--color-subtext2); }
  .btn--warn { border-color: var(--color-warning); color: var(--color-warning); }
  .btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
</style>
