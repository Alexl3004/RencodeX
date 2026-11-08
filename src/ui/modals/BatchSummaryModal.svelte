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
  
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { buildBatchSummary, type BatchRowKind } from "#lib/stores/encoding/batchSummary";
  import { outputName } from "#lib/stores/encoding/progressView";
  import { formatSize, formatTime } from "#lib/utils";
  import { Button, Modal } from "#components/base";
  import { listAnimate } from "#lib/actions/listAnimate";
  import Num from "#components/Num.svelte";
  import QualitySummary from "#components/verify/QualitySummary.svelte";
  import { summarizeQuality } from "#lib/stores/encoding/qualityMetric";
  import { hasAnyReport, VERIFY_EXPORT_FORMATS, VERIFY_EXPORT_MIME_LABEL, type VerifyExportFormat } from "#lib/stores/encoding/verifyExport";
  import { saveVerifyExport } from "#lib/stores/encoding/verifyExportSave";
  import type { FileResult } from "#lib/stores/types";
  import { ListChecks, RotateCcw, Eraser, Download } from "@lucide/svelte";

  type Props = { onclose: () => void };
  let { onclose }: Props = $props();

  const KIND_ICON: Record<BatchRowKind, string> = { ok: "✓", warning: "!", error: "✕", skipped: "↷", cancelled: "–" };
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
  title="Synthèse du lot"
  subtitle="{view.total} {plural(view.total, "fichier")}"
  icon={ListChecks}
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
      <div class="hero hero--{tone}">
        <span class="hero-icon" aria-hidden="true">{tone === "ok" ? "✓" : tone === "warning" ? "!" : "✕"}</span>
        <div class="hero-text">
          <strong>{headline}</strong>
          <span><Num value={view.okCount + view.warningCount} countUp />/<Num value={view.total} countUp /> {plural(view.okCount + view.warningCount, "fichier encodé", "fichiers encodés")}</span>
        </div>
      </div>

      <div class="tiles">
        <div class="tile tile--ok" style:--i="0"><span class="tile-k">OK</span><span class="tile-v"><Num value={view.okCount} countUp /></span></div>
        <div class="tile tile--warning" class:tile--zero={view.warningCount === 0} style:--i="1">
          <span class="tile-k">Avertissements</span><span class="tile-v"><Num value={view.warningCount} countUp /></span>
        </div>
        <div class="tile tile--failed" class:tile--zero={view.errorCount === 0} style:--i="2">
          <span class="tile-k">{plural(view.errorCount, "Erreur")}</span><span class="tile-v"><Num value={view.errorCount} countUp /></span>
        </div>
        <div class="tile" style:--i="3">
          <span class="tile-k">Économisé</span>
          <span class="tile-v" class:tile-v--neg={view.savedMb < 0}>{view.savedMb < 0 ? "+" : ""}{formatSize(Math.abs(view.savedMb))}</span>
          <span class="tile-s">{#if view.gainPct === null}—{:else}{view.gainPct >= 0 ? "−" : "+"}<Num value={Math.abs(view.gainPct)} decimals={1} suffix=" %" countUp />{/if}</span>
        </div>
        <div class="tile" style:--i="4">
          <span class="tile-k">Durée totale</span><span class="tile-v">{formatTime(view.totalSecs)}</span>
        </div>
        {#if view.skippedCount + view.cancelledCount > 0}
          <div class="tile" style:--i="5">
            <span class="tile-k">Non encodés</span><span class="tile-v"><Num value={view.skippedCount + view.cancelledCount} countUp /></span>
            <span class="tile-s">
              {[view.skippedCount > 0 ? `${view.skippedCount} ${plural(view.skippedCount, "ignoré")}` : "", view.cancelledCount > 0 ? `${view.cancelledCount} ${plural(view.cancelledCount, "annulé")}` : ""].filter(Boolean).join(" · ")}
            </span>
          </div>
        {/if}
      </div>

      <!-- Score de qualité moyen (VMAF / SSIM) : ex-puce de la bande du bas, rien si aucun score calculé. -->
      {#if summary && summarizeQuality(summary.files)}
        <div class="quality"><QualitySummary results={summary.files} /></div>
      {/if}

      {#if problemRows.length > 0}
        <section class="group">
          <h4 class="group-title">À voir <span class="group-n"><Num value={problemRows.length} /></span></h4>
          <ul class="rows" use:listAnimate>
            {#each problemRows as r (r.path)}
              <li class="row row--{r.kind}">
                <span class="ic ic--{r.kind}" aria-hidden="true">{KIND_ICON[r.kind]}</span>
                <div class="row-main">
                  <span class="row-label" title={r.name}>{r.name}</span>
                  <span class="row-msg">{KIND_LABEL[r.kind]}{r.detail ? ` — ${r.detail}` : ""}</span>
                </div>
                {#if r.hasReport}
                  <button type="button" class="mini" onclick={() => openReport(r.path, r.hasReport)} title="Ouvrir le rapport de vérification">Rapport</button>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if okRows.length > 0}
        {#if okOpen}
          <section class="group">
            <h4 class="group-title">Réussis <span class="group-n"><Num value={okRows.length} /></span></h4>
            <ul class="rows" use:listAnimate>
              {#each okRows as r (r.path)}
                <li class="row row--ok">
                  <span class="ic ic--ok" aria-hidden="true">✓</span>
                  <div class="row-main row-main--inline">
                    <span class="row-label" title={r.name}>{r.name}</span>
                    <span class="row-msg">{r.savedMb >= 0 ? "−" : "+"}{formatSize(Math.abs(r.savedMb))}</span>
                  </div>
                  {#if r.hasReport}
                    <button type="button" class="mini" onclick={() => openReport(r.path, r.hasReport)} title="Ouvrir le rapport de vérification">Rapport</button>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>
          {#if showOk && problemRows.length > 0}
            <button type="button" class="more" onclick={() => (showOk = false)}>Masquer les fichiers OK</button>
          {/if}
        {:else}
          <button type="button" class="more" onclick={() => (showOk = true)}>Afficher les {okRows.length} fichiers OK</button>
        {/if}
      {/if}
    </div>

    <div class="actions">
      <div class="export-grp" role="group" aria-label="Exporter le rapport de vérification du lot">
        <span class="export-lbl"><Download class="w-3 h-3" /> Rapport</span>
        {#each VERIFY_EXPORT_FORMATS as f}
          <Button size="sm" onclick={() => exportReport(f)} disabled={!exportable || exporting !== null}
            title={exportable ? `Exporter le rapport de vérification du lot en ${VERIFY_EXPORT_MIME_LABEL[f]}` : "Aucun rapport : la vérification était désactivée pour ce lot"}>
            {exporting === f ? "…" : VERIFY_EXPORT_MIME_LABEL[f]}
          </Button>
        {/each}
      </div>
      <div class="actions-right">
        <Button size="sm" onclick={clearDone} disabled={doneCount === 0 || busy}
          title="Retire de la liste les fichiers terminés (annulable)">
          <Eraser class="w-3 h-3" /> Retirer les terminés{doneCount > 0 ? ` (${doneCount})` : ""}
        </Button>
        <Button size="sm" variant="primary" onclick={retry} disabled={retryable === 0 || busy}
          title={retryable === 0 ? "Aucun fichier à relancer" : "Relance l'encodage des fichiers en échec ou ignorés par le garde-fou"}>
          <RotateCcw class="w-3 h-3" /> Réessayer les échecs{retryable > 0 ? ` (${retryable})` : ""}
        </Button>
      </div>
    </div>
  </div>
</Modal>
{/if}

<style>
  /* Conteneur de requêtes : les mises en page suivent la largeur réelle de la fenêtre (redimensionnable). */
  .bs { container: bs / inline-size; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .win-body { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 10px; padding: 10px; }
  .hero { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid transparent; }
  .hero--ok      { background: color-mix(in srgb, var(--color-success) 9%, transparent);  border-color: color-mix(in srgb, var(--color-success) 26%, transparent); }
  .hero--warning { background: color-mix(in srgb, var(--color-warning) 10%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .hero--failed  { background: color-mix(in srgb, var(--color-danger) 9%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 26%, transparent); }
  .hero-icon { width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-family: var(--font-mono), monospace; font-weight: 700; flex-shrink: 0; }
  .hero--ok .hero-icon      { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 18%, transparent); }
  .hero--warning .hero-icon { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 18%, transparent); }
  .hero--failed .hero-icon  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 18%, transparent); }
  .hero-text { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
  .hero-text strong { font-size: var(--fs-sm); color: var(--color-text); }
  .hero-text span { font-size: var(--fs-xs); color: var(--color-subtext); }
  .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }

  /* Bilan : les tuiles montent l'une après l'autre (un seul moment orchestré à l'ouverture). */

  .tile {
    animation: tile-in calc(0.28s * var(--motion-scale, 1)) cubic-bezier(0.22, 1, 0.36, 1) backwards;
    animation-delay: calc(var(--i, 0) * 45ms * var(--motion-scale, 1) + 80ms * var(--motion-scale, 1));
  }
  .hero-icon { animation: hero-pop calc(0.4s * var(--motion-scale, 1)) cubic-bezier(0.34, 1.56, 0.64, 1) backwards; animation-delay: calc(60ms * var(--motion-scale, 1)); }
  .tile { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; min-width: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
  .tile--zero { opacity: 0.5; }
  .tile-k { font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--color-subtext2); }
  .tile-v { font-family: var(--font-ui), sans-serif; font-variant-numeric: tabular-nums; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile--ok .tile-v { color: var(--color-success); }
  .tile--warning:not(.tile--zero) .tile-v { color: var(--color-warning); }
  .tile--failed:not(.tile--zero) .tile-v { color: var(--color-danger); }
  .tile-v--neg { color: var(--color-warning); }
  .tile-s { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Les sections ont `overflow: hidden` : sans `flex-shrink: 0`, le flex les écrase à la hauteur
     disponible (contenu coupé, non défilable) au lieu de laisser `.win-body` défiler. */

  .win-body > * { flex-shrink: 0; }
  .group { border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .group-title { display: flex; align-items: center; gap: 7px; margin: 0; padding: 7px 10px; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); border-bottom: 1px solid var(--color-border); }
  .group-n { margin-left: auto; font-family: var(--font-ui), sans-serif; font-size: var(--fs-2xs); font-weight: 500; color: var(--color-subtext2); }
  .rows { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: 9px; padding: 7px 10px; font-size: var(--fs-xs); line-height: 1.45; }
  .row + .row { border-top: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent); }
  .row--warning { background: color-mix(in srgb, var(--color-warning) 5%, transparent); }
  .row--error   { background: color-mix(in srgb, var(--color-danger) 6%, transparent); }
  .ic { flex-shrink: 0; width: 16px; text-align: center; font-family: var(--font-mono), monospace; font-weight: 700; color: var(--color-subtext); }
  .ic--ok { color: var(--color-success); }
  .ic--warning { color: var(--color-warning); }
  .ic--error { color: var(--color-danger); }
  .row-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
  .row-main--inline { flex-direction: row; gap: 8px; align-items: baseline; }
  .row-label { font-family: var(--font-mono), monospace; font-weight: 600; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .row-msg { color: var(--color-subtext); overflow-wrap: anywhere; flex-shrink: 0; }
  .row-main:not(.row-main--inline) .row-msg { flex-shrink: 1; font-size: var(--fs-2xs); }
  .row--error .row-msg { color: var(--color-danger); }
  .row--warning .row-msg { color: var(--color-warning); }
  .mini { display: inline-flex; align-items: center; padding: 3px 7px; border-radius: var(--radius-xs); border: 1px solid var(--color-border); background: transparent; color: var(--color-subtext); font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; white-space: nowrap; flex-shrink: 0; }
  .mini:hover { border-color: var(--color-accent); color: var(--color-accent); }
  .more { align-self: center; padding: 4px 12px; border: 1px dashed var(--color-border); border-radius: var(--radius-sm); background: transparent; color: var(--color-subtext); font-size: var(--fs-xs); }
  .more:hover { color: var(--color-accent); border-color: var(--color-accent); }
  .actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 10px; border-top: 1px solid var(--color-border); background: var(--color-surface); flex-shrink: 0; }
  .export-grp { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .export-lbl { display: inline-flex; align-items: center; gap: 4px; margin-right: 2px; font-family: var(--font-ui), sans-serif; font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
  .actions-right { display: flex; align-items: center; gap: 6px; }
  @container bs (max-width: 460px) {
    .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
    .win-body { padding: 8px; gap: 8px; }
    .actions { flex-wrap: wrap; justify-content: flex-end; }
    .export-grp { width: 100%; }
    .export-grp .actions :global(.btn) { flex: 1; justify-content: center; }
    .actions-right { width: 100%; }
    .actions :global(.btn) { flex: 1; justify-content: center; }
  }
  @media (max-height: 520px) {
    .win-body { gap: 6px; padding: 6px 8px; }
  }
  .quality { padding: 0 var(--sp-5, 16px) var(--sp-3, 8px); }
</style>
