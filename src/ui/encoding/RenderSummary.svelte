<!--
  RenderSummary — colonne de droite du panneau Lot (LotPanel), à côté du tableau du lot.
    · encodage en cours : bilan en direct (terminés, espace gagné, sortie estimée, échecs), lecture seule ;
    · lot terminé (« Et maintenant ») : ouvrir le dossier de sortie, réessayer les échecs, ouvrir le rapport du premier
      fichier à vérifier, retirer les terminés ; qualité moyenne (si des scores existent) et export du rapport du lot.
  Mêmes calculs et mêmes commandes que la fenêtre « Synthèse du lot ».
-->
<script lang="ts">
  import { FolderOpen, RotateCcw, FileSearch, ListX } from "@lucide/svelte";
  import { Button } from "#components/base";
  import QualitySummary from "#components/verify/QualitySummary.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { retryCounts, retryNoun, retryTitle } from "#lib/encoding/retryLabel";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { buildBatchSummary } from "#lib/stores/encoding/batchSummary";
  import { summarizeQuality } from "#lib/stores/encoding/qualityMetric";
  import { hasAnyReport, VERIFY_EXPORT_FORMATS, VERIFY_EXPORT_MIME_LABEL, type VerifyExportFormat } from "#lib/stores/encoding/verifyExport";
  import { saveVerifyExport } from "#lib/stores/encoding/verifyExportSave";
  import { outputName } from "#lib/stores/encoding/progressView";
  import { bilan, outputFolder } from "#lib/encoding/renderModel";
  import { revealPath } from "#lib/revealPath";
  import { formatSize, frNum } from "#lib/utils";
  import type { FileResult } from "#lib/stores/types";

  const files = $derived.by(() => {
    const paths = batchRun.paths;
    return paths ? encoder.files.filter((f) => paths.has(f.path)) : [];
  });
  const b = $derived(bilan(files));

  // ── Lot terminé ──
  const isBilan = $derived(renderView.isBilan);
  const summary = $derived(isBilan ? encoder.summary : null);
  const sv = $derived(summary ? buildBatchSummary(summary) : null);
  const folder = $derived(summary ? outputFolder(summary.files.filter((r) => r.status === "ok").map((r) => r.output_path ?? "")) : null);
  const retryable = $derived(encoder.files.filter(isRetryable).length);
  const retryC = $derived(retryCounts(encoder.files));
  const doneCount = $derived(encoder.files.filter((f) => f.status === "done").length);
  const toCheck = $derived(sv?.rows.find((r) => r.hasReport && (r.kind === "warning" || r.kind === "error")) ?? null);
  const toCheckName = $derived.by(() => {
    if (!toCheck) return "";
    const f = encoder.files.find((x) => x.path === toCheck.path);
    return f?.cleaned?.season_episode || (f ? outputName(f) : toCheck.name);
  });
  const quality = $derived(summary ? summarizeQuality(summary.files) : null);
  const exportable = $derived(summary ? hasAnyReport(summary) : false);

  function nameOf(r: FileResult): string {
    const f = encoder.files.find((x) => x.path === r.path || x.filename === r.name);
    return f ? outputName(f) : r.name;
  }
  let exporting = $state<VerifyExportFormat | null>(null);
  async function exportReport(format: VerifyExportFormat) {
    if (!summary || exporting) return;
    exporting = format;
    try { await saveVerifyExport(format, summary, nameOf); }
    finally { exporting = null; }
  }
  function retry() {
    if (retryable === 0) return;
    void encoder.retryFailed();
  }
  function openReport() {
    if (!toCheck) return;
    inspector.showVerification(toCheck.path);
    renderView.show(false);
  }
  function clearDone() {
    encoder.clearDone();
    renderView.show(false);
  }
</script>

<aside class="rs" aria-label={isBilan ? "Et maintenant" : "Bilan du lot en cours"}>
  {#if isBilan}
    <header class="rs-head">Et maintenant</header>
    <div class="rs-actions">
      <Button variant="primary" disabled={!folder} onclick={() => folder && void revealPath(folder.dir)}
        title={folder ? folder.dir : "Aucun fichier produit"}>
        <FolderOpen class="ico" aria-hidden="true" />Ouvrir le dossier de sortie
      </Button>
      {#if retryable > 0}
        <Button onclick={retry} title={retryTitle(retryC)}>
          <RotateCcw class="ico" aria-hidden="true" />Réessayer ({retryNoun(retryC)})
        </Button>
      {/if}
      {#if toCheck}
        <Button onclick={openReport} title="Ouvrir le rapport de vérification dans l'inspecteur">
          <FileSearch class="ico" aria-hidden="true" />Rapport de {toCheckName}
        </Button>
      {/if}
      {#if doneCount > 0}
        <Button variant="ghost" onclick={clearDone} title="Retire de la file les fichiers terminés (annulable avec Ctrl+Z)">
          <ListX class="ico" aria-hidden="true" />Retirer les terminés de la file
        </Button>
      {/if}
    </div>
    {#if quality}
      <div class="rs-block">
        <span class="rs-label">Qualité</span>
        <QualitySummary results={summary?.files ?? []} />
      </div>
    {/if}
    <div class="rs-block">
      <span class="rs-label">Rapport de vérification du lot</span>
      <div class="rs-export" role="group" aria-label="Exporter le rapport de vérification du lot">
        {#each VERIFY_EXPORT_FORMATS as f}
          <Button size="sm" onclick={() => exportReport(f)} disabled={!exportable || exporting !== null}
            title={exportable ? `Exporter en ${VERIFY_EXPORT_MIME_LABEL[f]}` : "Aucun rapport : la vérification était désactivée pour ce lot"}>
            {exporting === f ? "…" : VERIFY_EXPORT_MIME_LABEL[f]}
          </Button>
        {/each}
      </div>
    </div>
    <p class="rs-note">Le bilan reste disponible jusqu'au prochain lot : bouton « Synthèse » de la barre du bas.</p>
  {:else}
    <header class="rs-head">En direct</header>
    <dl class="rs-kv">
      <div><dt>Terminés</dt><dd>{b.done} / {b.total}</dd></div>
      <!-- Lot plus lourd que la source : « Espace perdu », en alerte, plutôt qu'un « gain » précédé d'un « + ». -->
      <div><dt>{b.savedMb < 0 ? "Espace perdu" : "Espace gagné"}</dt>
        <dd class:rs-ok={b.savedMb > 0} class:rs-warn={b.savedMb < 0}>{b.savedPct === null ? "—" : `${formatSize(Math.abs(b.savedMb))} · ${b.savedMb >= 0 ? "−" : "+"}${frNum(Math.abs(b.savedPct), 0)} %`}</dd></div>
      <div title="D'après le taux de compression des fichiers terminés du lot"><dt>Sortie estimée du lot</dt><dd>{b.outputMb === null ? "—" : `≈ ${formatSize(b.outputMb)}`}</dd></div>
      <div><dt>Échecs</dt><dd class:rs-err={b.failed > 0}>{b.failed}</dd></div>
    </dl>
    <p class="rs-note">Le gain et la sortie estimée se précisent à chaque fichier terminé.</p>
  {/if}
</aside>

<style>
  .rs { flex: none; width: var(--lot-side-w); min-height: 0; overflow: auto; display: flex; flex-direction: column; background: var(--color-layer-0); border-left: 1px solid var(--color-border); }
  .rs-head { flex: none; display: flex; align-items: center; min-height: var(--bar-h); padding: 0 var(--sp-5); background: var(--bar-bg); border-bottom: 1px solid var(--color-border); font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .rs-kv { display: flex; flex-direction: column; gap: var(--sp-5); margin: 0; padding: var(--sp-6) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .rs-kv div { display: flex; flex-direction: column; gap: var(--sp-1); }
  .rs-kv dt { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .rs-kv dd { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .rs-ok { color: var(--color-success) !important; }
  .rs-err { color: var(--color-danger) !important; }
  .rs-warn { color: var(--color-warning) !important; }
  .rs-note { margin: 0; padding: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .rs-actions { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .rs-actions :global(.btn) { justify-content: flex-start; }
  .rs-block { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .rs-label { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .rs-export { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
</style>
