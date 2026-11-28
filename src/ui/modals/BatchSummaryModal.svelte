<!--
  Synthèse de fin de lot : fichiers OK, avertissements de vérification, erreurs, Mo économisés,
  durée totale. Actions : « Réessayer les échecs » (retry par fichier existant) et
  « Retirer les terminés » (annulable avec Ctrl+Z).
  S'ouvre à la fin d'un lot de plusieurs fichiers, ou depuis le bouton « Synthèse » du footer.
  « Rapport » exporte la vérification de tout le lot (CSV / JSON / HTML).
  Un clic sur une ligne qui a un rapport ouvre le rapport de vérification détaillé.
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { retryCounts, retryNoun, retryTitle } from "#lib/encoding/retryLabel";
  
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { buildBatchSummary, type BatchRowKind } from "#lib/stores/encoding/batchSummary";
  import { outputName } from "#lib/stores/encoding/progressView";
  import { formatSize, formatTime } from "#lib/utils";
  import { Button, Flyout, Modal } from "#components/base";
  import { listAnimate } from "#lib/actions/listAnimate";
  import Num from "#components/Num.svelte";
  import { formatQualityScoreExact, summarizeQuality } from "#lib/stores/encoding/qualityMetric";
  import { hasAnyReport, VERIFY_EXPORT_FORMATS, VERIFY_EXPORT_MIME_LABEL, type VerifyExportFormat } from "#lib/stores/encoding/verifyExport";
  import { saveVerifyExport } from "#lib/stores/encoding/verifyExportSave";
  import type { FileResult } from "#lib/stores/types";
  import { RotateCcw, Trash2, Download, CircleCheck, TriangleAlert, CircleX, CircleMinus, SkipForward, ChevronDown, ChevronRight } from "@lucide/svelte";
  import type { Component } from "svelte";

  type Props = { onclose: () => void };
  let { onclose }: Props = $props();

  const KIND_ICON: Record<BatchRowKind, Component<any>> = {
    ok: CircleCheck, warning: TriangleAlert, error: CircleX, skipped: SkipForward, cancelled: CircleMinus,
  };
  const KIND_LABEL: Record<BatchRowKind, string> = {
    ok: "OK", warning: "Avertissement", error: "Erreur", skipped: "Ignoré", cancelled: "Annulé",
  };

  let summary = $derived(encoder.summary);
  // Nom de sortie courant (celui du tableau) plutôt que le nom brut du backend.
  function nameOf(r: FileResult): string {
    const f = encoder.files.find((x) => x.path === r.path || x.filename === r.name);
    return f ? outputName(f) : r.name;
  }
  let view = $derived(summary ? buildBatchSummary(summary, nameOf) : null);

  // Export du rapport de vérification du lot (CSV / JSON / HTML).
  let exportable = $derived(summary ? hasAnyReport(summary) : false);
  let exporting = $state<VerifyExportFormat | null>(null);
  async function exportReport(format: VerifyExportFormat) {
    if (!summary || exporting) return;
    exporting = format;
    try { await saveVerifyExport(format, summary, nameOf); }
    finally { exporting = null; }
  }

  let showOk = $state(false);
  let exportOpen = $state(false);
  let problemRows = $derived(view?.rows.filter((r) => r.kind !== "ok") ?? []);
  let okRows = $derived(view?.rows.filter((r) => r.kind === "ok") ?? []);
  // Rien d'autre à montrer : on déplie la liste des fichiers OK d'office.
  let okOpen = $derived(showOk || problemRows.length === 0);

  let retryable = $derived(encoder.files.filter(isRetryable).length);
  let doneCount = $derived(encoder.files.filter((f) => f.status === "done").length);
  let busy = $derived(encoder.encoding);

  // Tonalité de l'en-tête : le pire état du lot.
  let tone = $derived<"ok" | "warning" | "failed">(
    !view ? "ok" : view.errorCount > 0 ? "failed" : view.warningCount > 0 || view.skippedCount > 0 || view.cancelledCount > 0 ? "warning" : "ok",
  );
  let headline = $derived.by(() => {
    if (!view) return "";
    if (view.errorCount === 0 && view.warningCount === 0 && view.skippedCount === 0 && view.cancelledCount === 0)
      return "Tous les fichiers sont encodés sans anomalie";
    if (view.okCount === 0 && view.warningCount === 0) return view.cancelledCount === view.total ? "Lot annulé" : "Aucun fichier encodé";
    return "Lot terminé, quelques points à voir";
  });

  const plural = (n: number, one: string, many = one + "s") => (n > 1 ? many : one);

  /** Score de qualité moyen (VMAF / SSIM), ou null si aucun score n'a été calculé. */
  let quality = $derived.by(() => {
    const q = summary ? summarizeQuality(summary.files) : null;
    if (!q) return null;
    const digits = q.metric === "vmaf" ? 1 : 2;
    const value = q.mean.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const tip = `Moyenne sur ${q.count} fichier${q.count > 1 ? "s" : ""} — min ${formatQualityScoreExact(q.metric, q.min)}, max ${formatQualityScoreExact(q.metric, q.max)}`;
    return { label: q.metric === "vmaf" ? "VMAF" : "SSIM", value, tip };
  });
  /** Sous-libellé de « encodés » : ce qui n'a pas été encodé, s'il y en a. */
  let notEncoded = $derived(
    !view ? "" : [
      view.skippedCount > 0 ? `${view.skippedCount} ${plural(view.skippedCount, "ignoré")}` : "",
      view.cancelledCount > 0 ? `${view.cancelledCount} ${plural(view.cancelledCount, "annulé")}` : "",
      view.errorCount > 0 ? `${view.errorCount} en échec` : "",
    ].filter(Boolean).join(" · "),
  );

  function retry() {
    if (busy || retryable === 0) return;
    onclose();               // le lot suivant remplace la synthèse
    void encoder.retryFailed();
  }

  /** Retire les fichiers terminés de la liste (même comportement que le clic droit sur le filtre « Terminés »). */
  function clearDone() {
    const paths = encoder.files.filter((f) => f.status === "done").map((f) => f.path);
    if (paths.length === 0) return;
    const n = paths.length;
    encoder.removeFiles(paths);
    encoder.log(`${n} ${plural(n, "fichier terminé retiré", "fichiers terminés retirés")} de la liste`, "info");
  }

  function openReport(path: string, hasReport: boolean) {
    if (hasReport && encoder.files.find((f) => f.path === path)?.result?.verify) { inspector.showVerification(path); onclose(); }
  }

  // Taille initiale bornée à la fenêtre de l'app (petite fenêtre : la synthèse la remplit presque).
  const W = 560, H = 520, MARGIN = 8;
  const winW = Math.max(280, Math.min(W, window.innerWidth - 2 * MARGIN));
  const winH = Math.max(240, Math.min(H, window.innerHeight - 2 * MARGIN));
</script>

{#if view}
<Modal
  title={headline}
  subtitle="{view.total} {plural(view.total, "fichier")}"
  icon={tone === "ok" ? CircleCheck : tone === "warning" ? TriangleAlert : CircleX}
  tone={tone === "ok" ? "success" : tone === "warning" ? "warn" : "danger"}
  width={winW}
  height={winH}
  resizable={{ minWidth: Math.min(380, winW), minHeight: Math.min(280, winH) }}
  flush
  dim
  {onclose}
>
  <div class="bs">
    <div class="win-body">
      <!-- Chiffres du lot : une ligne, libellé sous la valeur ; la couleur ne marque qu'un lot qui a grossi. -->
      <div class="metrics">
        <div class="metric">
          <span class="metric-v"><Num value={view.okCount + view.warningCount} countUp />/<Num value={view.total} countUp /></span>
          <span class="metric-k">{plural(view.okCount + view.warningCount, "encodé")}{notEncoded ? ` · ${notEncoded}` : ""}</span>
        </div>
        <div class="metric">
          <span class="metric-v" class:metric-v--neg={view.savedMb < 0}>{view.savedMb < 0 ? "+" : ""}{formatSize(Math.abs(view.savedMb))}</span>
          <span class="metric-k">{view.savedMb < 0 ? "en plus" : "économisés"}{#if view.gainPct !== null} · {view.gainPct >= 0 ? "−" : "+"}<Num value={Math.abs(view.gainPct)} decimals={1} suffix=" %" countUp />{/if}</span>
        </div>
        <div class="metric">
          <span class="metric-v">{formatTime(view.totalSecs)}</span>
          <span class="metric-k">durée</span>
        </div>
        {#if quality}
          <div class="metric" title={quality.tip}>
            <span class="metric-v">{quality.value}</span>
            <span class="metric-k">{quality.label} moyen</span>
          </div>
        {/if}
      </div>

      {#if problemRows.length > 0}
        <section class="group" aria-label="À voir">
          <h4 class="group-head">À voir <span class="group-n"><Num value={problemRows.length} /></span></h4>
          <ul class="rows" use:listAnimate>
            {#each problemRows as r (r.path)}
              {@const Icon = KIND_ICON[r.kind]}
              <li class="row row--{r.kind}">
                <Icon class="ico-sm ic ic--{r.kind}" aria-label={KIND_LABEL[r.kind]} />
                <span class="row-main">
                  <span class="row-label" title={r.name}>{r.name}</span>
                  <span class="row-msg" title={r.detail || KIND_LABEL[r.kind]}>{r.detail || KIND_LABEL[r.kind]}</span>
                </span>
                {#if r.hasReport}
                  <Button variant="ghost" size="sm" class="mini" onclick={() => openReport(r.path, r.hasReport)} title="Ouvrir le rapport de vérification">Rapport</Button>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if okRows.length > 0}
        <section class="group" aria-label="Réussis">
          {#if problemRows.length > 0}
            <Button variant="ghost" class="group-toggle" aria-expanded={okOpen} onclick={() => (showOk = !showOk)}>
              <ChevronRight class="ico-sm chev-toggle {okOpen ? 'chev-toggle--open' : ''}" aria-hidden="true" />
              Réussis <span class="group-n"><Num value={okRows.length} /></span>
            </Button>
          {:else}
            <h4 class="group-head">Réussis <span class="group-n"><Num value={okRows.length} /></span></h4>
          {/if}
          {#if okOpen}
            <ul class="rows" use:listAnimate>
              {#each okRows as r (r.path)}
                <li class="row row--ok">
                  <CircleCheck class="ico-sm ic ic--ok" aria-label={KIND_LABEL.ok} />
                  <span class="row-label" title={r.name}>{r.name}</span>
                  <span class="row-msg row-msg--num">{r.savedMb >= 0 ? "−" : "+"}{formatSize(Math.abs(r.savedMb))}</span>
                  {#if r.hasReport}
                    <Button variant="ghost" size="sm" class="mini" onclick={() => openReport(r.path, r.hasReport)} title="Ouvrir le rapport de vérification">Rapport</Button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}
    </div>

    <div class="actions">
      <Flyout label="Exporter le rapport de vérification du lot" bind:open={exportOpen} placement="top-start" width={220}
        disabled={!exportable || exporting !== null}
        title={exportable ? "Exporter le rapport de vérification du lot" : "Aucun rapport : la vérification était désactivée pour ce lot"}>
        {#snippet trigger()}<Download class="ico" aria-hidden="true" /> {exporting ? "Export…" : "Exporter le rapport"} <ChevronDown class="ico-sm" aria-hidden="true" />{/snippet}
        <div class="export-list">
          {#each VERIFY_EXPORT_FORMATS as f}
            <Button variant="ghost" size="sm" class="export-item" onclick={() => { exportOpen = false; void exportReport(f); }}>
              {VERIFY_EXPORT_MIME_LABEL[f]}
            </Button>
          {/each}
        </div>
      </Flyout>
      <div class="actions-right">
        <Button size="md" variant="ghost" onclick={clearDone} disabled={doneCount === 0 || busy}
          title="Retire de la liste les fichiers terminés (annulable)">
          <Trash2 class="ico" /> Retirer les terminés{doneCount > 0 ? ` (${doneCount})` : ""}
        </Button>
        {#if retryable > 0}
          <Button size="md" variant="primary" onclick={retry} disabled={busy}
            title={retryTitle(retryCounts(encoder.files))}>
            <RotateCcw class="ico" /> Réessayer ({retryNoun(retryCounts(encoder.files))})
          </Button>
        {:else}
          <Button size="md" variant="primary" onclick={onclose}>Fermer</Button>
        {/if}
      </div>
    </div>
  </div>
</Modal>
{/if}

<style>
  /* Conteneur de requêtes : les mises en page suivent la largeur réelle de la fenêtre (redimensionnable). */
  .bs { container: bs / inline-size; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .win-body { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .win-body > * { flex-shrink: 0; }
  /* Chiffres : valeur semibold, libellé atténué dessous ; une ligne, filet dessous. */
  /* Maquette L3-14 : quatre chiffres en grand sur une grille, libellé dessous ; filet dessous. */
  .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: var(--sp-4) var(--sp-6); margin: 0 var(--sp-6); padding: var(--sp-6) 0 var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .metric { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
  .metric-v { font-variant-numeric: tabular-nums; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .metric-v--neg { color: var(--color-warning); }
  .metric-k { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  /* Groupes : titre discret (sans bandeau), lignes sans filet. */
  .group { padding: var(--sp-4) var(--sp-6) var(--sp-2); }
  .group-head { display: flex; align-items: center; gap: var(--sp-4); margin: 0; min-height: var(--ctl-h-sm); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .group :global(.btn.group-toggle) { display: flex; width: auto; min-height: var(--ctl-h-sm); justify-content: flex-start; gap: var(--sp-3); margin-left: calc(-1 * var(--sp-2)); padding: 0 var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .group-n { font-weight: 400; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .rows { list-style: none; margin: var(--sp-2) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); font-size: var(--fs-sm); }
  .row :global(.ic) { flex-shrink: 0; width: 18px; height: 18px; color: var(--color-subtext); }
  .row :global(.ic--ok) { color: var(--color-success); }
  .row :global(.ic--warning) { color: var(--color-warning); }
  .row :global(.ic--error) { color: var(--color-danger); }
  .row-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .row-label { flex: 1 1 auto; min-width: 0; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row-msg { min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row-msg--num { flex: none; font-variant-numeric: tabular-nums; }
  .row--error .row-msg { color: var(--color-danger); }
  .row--warning .row-msg { color: var(--color-warning); }
  .row :global(.btn.mini) { flex-shrink: 0; font-weight: 400; color: var(--color-text); }
  /* Pied : même fond que le pied des fenêtres (Modal). */
  .actions { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-5) var(--sp-6); border-top: 1px solid var(--color-border); background: var(--win-footer-bg); flex-shrink: 0; }
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); }
  .export-list { display: flex; flex-direction: column; }
  .export-list :global(.btn.export-item) { justify-content: flex-start; font-weight: 400; }
  @container bs (max-width: 460px) {
    .metrics { gap: var(--sp-4) var(--sp-5); padding: var(--sp-4); }
    .actions { flex-wrap: wrap; justify-content: flex-end; }
    .actions-right { width: 100%; }
    .actions-right :global(.btn) { flex: 1; justify-content: center; }
  }
</style>
