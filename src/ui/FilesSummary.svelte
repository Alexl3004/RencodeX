<!--
  FilesSummary — résumé de la liste, une ligne, dans la barre du bas (au repos, voir ProgressStrip).
  Nombre de fichiers (ou de la sélection), taille totale, estimation durée / taille de sortie avant lancement,
  pistes de sous-titres, erreurs. Le détail d'un fichier est dans l'onglet Infos de l'inspecteur.
  Les alertes (contrôles avant encodage, tâches en cours) sont dans DockAlerts.
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import Num from "#components/Num.svelte";
  import { formatSize } from "#lib/utils";
  import {
    estimateBatch,
    describeBatchEstimate,
    type BatchEstimate,
    type EstimateJobInput,
  } from "#lib/stores/encoding/diskSpace";
  import {
    aggregateFiles,
    isSelectionActive,
    selectActiveFiles,
  } from "#lib/stores/encoding/progressView";
  import { Clock, Package } from "@lucide/svelte";

  // ── Sélection / agrégats ────────────────────────────────────────────────
  let sel = $derived({
    encodeMode: encoder.encodeSelectionMode,
    encodeSelected: encoder.selectedForEncoding,
    extractMode: encoder.extractSelectionMode,
    extractSelected: encoder.selectedForExtraction,
  });
  let activeFiles = $derived(selectActiveFiles(encoder.files, sel));
  let selectionActive = $derived(isSelectionActive(sel));
  let agg = $derived(aggregateFiles(activeFiles));

  // ── Estimation avant lancement (anti-rebond, ignorée si erreur) ─────────
  let previewJobs = $derived<EstimateJobInput[]>(
    activeFiles
      .filter((f) => f.status === "ready")
      .map((f) => {
        // Réglages effectifs de chaque fichier (préréglage propre ou global)
        const s = encoder.settingsFor(f.preset_id);
        return {
          size_mb: f.size_mb,
          video_mode: s.videoMode,
          crf: s.crf,
          preset: s.preset ?? "p5",
          video_codec: s.videoCodec,
          duration_secs: f.duration_secs,
        };
      }),
  );
  let batchEstimate = $state<BatchEstimate | null>(null);
  let batchView = $derived(batchEstimate ? describeBatchEstimate(batchEstimate) : null);
  let estimateSeq = 0;

  $effect(() => {
    const jobs = previewJobs;
    const busy = encoder.encoding;
    const seq = ++estimateSeq;
    if (busy || jobs.length === 0) {
      batchEstimate = null;
      return;
    }
    const timer = setTimeout(async () => {
      const result = await estimateBatch(jobs);
      if (seq === estimateSeq) batchEstimate = result;
    }, 300);
    return () => clearTimeout(timer);
  });

</script>

<div class="summary-wrap" aria-label="Résumé de la liste" aria-live="polite">
  <div class="summary">
    {#if agg.count === 0}
      <span class="lbl keep empty-msg">Ajoutez des fichiers pour commencer</span>

    {:else}
      {#if selectionActive}<span class="tag">Sélection</span>{/if}
      <span class="item"><span class="val"><Num value={agg.count} /></span><span class="lbl keep">fichier{agg.count > 1 ? "s" : ""}</span></span>
      <span class="item"><span class="val">{formatSize(agg.totalMb)}</span><span class="lbl">total</span></span>

      {#if batchView}
        {#if batchView.timeLabel}
          <span class="item" title={batchView.timeTitle}>
            <Clock class="ico muted" aria-hidden="true" />
            <span class="val">{batchView.timeLabel}</span><span class="lbl">durée</span>
          </span>
        {:else}
          <span class="item dim" title={batchView.timeTitle}>
            <Clock class="ico muted" aria-hidden="true" />
            <span class="lbl">durée estimée après 3 encodages</span>
          </span>
        {/if}
        {#if batchView.sizeLabel}
          <span class="item" title={batchView.sizeTitle}>
            <Package class="ico muted" aria-hidden="true" />
            <span class="val">{batchView.sizeLabel}</span><span class="lbl">sortie</span>
          </span>
        {/if}
      {/if}

      {#if agg.subCount > 0}
        <span class="item opt-sub"><span class="val"><Num value={agg.subCount} /></span><span class="lbl">pistes sub</span></span>
      {/if}
      {#if agg.errorCount > 0}
        <span class="item">
          <span class="val danger"><Num value={agg.errorCount} /></span>
          <span class="lbl">erreur{agg.errorCount > 1 ? "s" : ""}</span>
        </span>
      {/if}
    {/if}
  </div>
</div>


<style>
  .summary-wrap { flex: 1 1 0; min-width: 0; container-type: inline-size; }
  .summary {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 12px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .summary > * { flex-shrink: 0; }
  .summary > .empty-msg { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }

  :global(.summary .ico) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.summary .muted) { color: var(--color-subtext2); }

  .item { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .item.dim { opacity: 0.55; }
  .val { font-weight: 600; color: var(--color-text); }
  .val.danger { color: var(--color-danger); }
  .lbl { color: var(--color-subtext); }
  .tag {
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-text);
    background: var(--color-muted); border-radius: var(--r-ctl); padding: 1px 8px;
  }




  /* Réduction progressive : on retire d'abord le moins important */
  @container (max-width: 520px) {
    .summary .lbl:not(.keep) { display: none; }
    .opt-sub, .item.dim { display: none; }
  }
</style>
