<!--
  Rapport de vérification d'un fichier encodé : critères regroupés par thème, valeur attendue
  face à la valeur constatée, score de qualité, garde-fou taille, sort de la source.
  Navigation entre les fichiers vérifiés (filtre Tous / Avertissements / Échecs).
  Depuis le rapport : déplacer / mettre à la corbeille la source après coup (sans réencoder).
  Mise en page adaptée aux petites fenêtres (container queries sur la largeur du panneau).
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { verifyReportUi } from "$lib/stores/encoding/verifyReportUi.svelte";
  import {
    VERIFY_CHECK_LABEL, VERIFY_STATUS_ICON, VERIFY_STATUS_LABEL,
    countChecks, filesWithReport, formatVerifyReport, groupVerifyChecks, verifyHeadline,
    type VerifyFilter,
  } from "$lib/stores/encoding/verify";
  import { formatQualityScoreExact } from "$lib/stores/encoding/qualityMetric";
  import { sizeDeltaText } from "$lib/stores/encoding/sizeGuard";
  import {
    canApplySourceLater, isSourceGone, laterConfirmText, moveDirLabel, sourceLaterBlockedReason,
    type LaterSourceAction,
  } from "$lib/stores/encoding/sourceAction";
  import { applySourceActionLater } from "$lib/stores/encoding/sourceActionLater";
  import { formatSize } from "$lib/utils";
  import { draggable } from "$lib/actions/draggable";
  import {
    X, ShieldCheck, ShieldAlert, ShieldX, Copy, Check, FolderOpen, FolderInput, Trash2, ChevronLeft, ChevronRight,
  } from "@lucide/svelte";

  type Props = { path: string; onclose: () => void };
  let { path, onclose }: Props = $props();

  const SOURCE_OUTCOME_LABEL = { moved: "Déplacée", trashed: "À la corbeille", kept: "Conservée", failed: "Action impossible" } as const;

  let filter = $state<VerifyFilter>("all");
  let showOk = $state(false);
  let copied = $state(false);
  // Action sur la source : « pending » = en attente de confirmation, « busy » = appel en cours.
  let pending = $state<LaterSourceAction | null>(null);
  let busy = $state(false);

  let allWithReport = $derived(filesWithReport(encoder.files, "all"));
  let counts = $derived({
    all: allWithReport.length,
    warning: filesWithReport(encoder.files, "warning").length,
    failed: filesWithReport(encoder.files, "failed").length,
  });
  // Liste de navigation : le fichier courant reste dedans même s'il ne correspond pas au filtre.
  let navList = $derived.by(() => {
    const list = filesWithReport(encoder.files, filter);
    return list.some((f) => f.path === path) ? list : filesWithReport(encoder.files, "all");
  });
  let file = $derived(encoder.files.find((f) => f.path === path) ?? null);
  let report = $derived(file?.result?.verify ?? null);
  let idx = $derived(navList.findIndex((f) => f.path === path));

  let groups = $derived(report ? groupVerifyChecks(report) : []);
  let tally = $derived(report ? countChecks(report) : { ok: 0, warning: 0, failed: 0 });
  let headline = $derived(report ? verifyHeadline(report) : "");

  // Un fichier OK n'a rien à montrer d'autre que sa liste : on la déplie d'office.
  let okOpen = $derived(showOk || (tally.warning === 0 && tally.failed === 0));

  function go(delta: number) {
    if (navList.length === 0) return;
    const i = idx < 0 ? 0 : (idx + delta + navList.length) % navList.length;
    verifyReportUi.open(navList[i].path);
  }
  function setFilter(f: VerifyFilter) {
    filter = f;
    const list = filesWithReport(encoder.files, f);
    if (list.length > 0 && !list.some((x) => x.path === path)) verifyReportUi.open(list[0].path);
  }

  async function copyReport() {
    if (!file || !report) return;
    try {
      await navigator.clipboard.writeText(formatVerifyReport(file.filename, report));
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch { /* presse-papiers indisponible : ignoré */ }
  }
  async function reveal() {
    const out = file?.result?.path;
    if (!out) return;
    try { await invoke("reveal_in_explorer", { path: out }); }
    catch (e) { console.error("reveal_in_explorer", e); }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") { if (pending && !busy) pending = null; else onclose(); }
    else if (busy) return;
    else if (e.key === "ArrowLeft" && !(e.target instanceof HTMLInputElement)) go(-1);
    else if (e.key === "ArrowRight" && !(e.target instanceof HTMLInputElement)) go(1);
  }

  // Position initiale : centrée, puis libre (draggable).
  // Taille initiale bornée à la fenêtre de l'app (petite fenêtre : le panneau la remplit presque).
  const W = 580, H = 560, MARGIN = 8;
  const winW = Math.max(280, Math.min(W, window.innerWidth - 2 * MARGIN));
  const winH = Math.max(240, Math.min(H, window.innerHeight - 2 * MARGIN));
  let panelEl = $state<HTMLDivElement | null>(null);
  const startPos = {
    x: Math.max(MARGIN, (window.innerWidth - winW) / 2),
    y: Math.max(MARGIN, (window.innerHeight - winH) / 2),
  };

  let status = $derived(report?.status ?? "ok");
  let result = $derived(file?.result ?? null);

  let canLater = $derived(canApplySourceLater(result));
  let sourceGone = $derived(isSourceGone(result));
  let laterBlocked = $derived(sourceLaterBlockedReason(result));
  let moveDir = $derived(moveDirLabel(encoder.sourceMoveDir));

  // Changer de fichier annule une confirmation en attente : elle ne doit jamais viser le suivant.
  $effect(() => { void path; pending = null; });

  async function confirmLater() {
    if (!pending || !file || busy) return;
    const action = pending;
    busy = true;
    try { await applySourceActionLater(file.path, action, encoder.sourceMoveDir); }
    finally { busy = false; pending = null; }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="backdrop" role="presentation" onclick={onclose}></div>

<div
  bind:this={panelEl}
  class="win"
  style="left:{startPos.x}px; top:{startPos.y}px; width:{winW}px; height:{winH}px;"
  role="dialog"
  aria-modal="true"
  aria-label="Rapport de vérification {file?.filename ?? ''}"
  data-surface="modal"
  use:draggable={{ handle: ".titlebar", ignoreFrom: "button", resizable: { minWidth: Math.min(420, winW), minHeight: Math.min(280, winH) } }}
>
  <div class="titlebar">
    <div class="titlebar-left">
      <div class="win-icon win-icon--{status}">
        {#if status === "ok"}<ShieldCheck class="w-3.5 h-3.5" />
        {:else if status === "warning"}<ShieldAlert class="w-3.5 h-3.5" />
        {:else}<ShieldX class="w-3.5 h-3.5" />{/if}
      </div>
      <span class="win-title" title={file?.filename}>Vérification — {file?.filename ?? "…"}</span>
    </div>
    <button class="win-btn win-btn--close" onclick={onclose} aria-label="Fermer"><X class="w-3.5 h-3.5" /></button>
  </div>

  <!-- Navigation entre fichiers vérifiés -->
  <div class="nav">
    <div class="seg" role="radiogroup" aria-label="Filtrer les fichiers">
      <button type="button" role="radio" aria-checked={filter === "all"} class="seg-btn" class:seg-btn--on={filter === "all"} onclick={() => setFilter("all")}>Tous <b>{counts.all}</b></button>
      <button type="button" role="radio" aria-checked={filter === "warning"} class="seg-btn seg-btn--warning" class:seg-btn--on={filter === "warning"} disabled={counts.warning === 0} onclick={() => setFilter("warning")}>Avert. <b>{counts.warning}</b></button>
      <button type="button" role="radio" aria-checked={filter === "failed"} class="seg-btn seg-btn--failed" class:seg-btn--on={filter === "failed"} disabled={counts.failed === 0} onclick={() => setFilter("failed")}>Échecs <b>{counts.failed}</b></button>
    </div>
    <div class="pager">
      <button type="button" class="win-btn" onclick={() => go(-1)} disabled={navList.length < 2} aria-label="Fichier précédent" title="Précédent (←)"><ChevronLeft class="w-3.5 h-3.5" /></button>
      <span class="pager-n">{idx >= 0 ? idx + 1 : "–"} / {navList.length}</span>
      <button type="button" class="win-btn" onclick={() => go(1)} disabled={navList.length < 2} aria-label="Fichier suivant" title="Suivant (→)"><ChevronRight class="w-3.5 h-3.5" /></button>
    </div>
  </div>

  <div class="win-body">
    {#if !report || !result}
      <p class="state-msg">Aucun rapport de vérification pour ce fichier.</p>
    {:else}
      <!-- Synthèse -->
      <div class="hero hero--{status}">
        <span class="hero-icon" aria-hidden="true">{VERIFY_STATUS_ICON[status]}</span>
        <div class="hero-text">
          <strong>{VERIFY_STATUS_LABEL[status]}</strong>
          <span>{headline}</span>
        </div>
        <div class="tally" aria-label="Répartition des critères">
          <span class="t t--ok" title="Critères OK">✓ {tally.ok}</span>
          <span class="t t--warning" class:t--zero={tally.warning === 0} title="Avertissements">! {tally.warning}</span>
          <span class="t t--failed" class:t--zero={tally.failed === 0} title="Échecs">✕ {tally.failed}</span>
        </div>
      </div>

      <!-- Tuiles : taille, qualité, source -->
      <div class="tiles">
        <div class="tile">
          <span class="tile-k">Taille</span>
          <span class="tile-v">{formatSize(result.original_mb)} → {formatSize(result.encoded_mb)}</span>
          <span class="tile-s">{sizeDeltaText(result.original_mb, result.encoded_mb) || "—"}{result.size_guard ? " · plus lourde que la source" : ""}</span>
        </div>
        <div class="tile">
          <span class="tile-k">Qualité</span>
          {#if result.quality_metric && result.quality_score !== undefined}
            <span class="tile-v">{formatQualityScoreExact(result.quality_metric, result.quality_score)}</span>
            <span class="tile-s">{result.quality_metric.toUpperCase()}, sortie vs source</span>
          {:else}
            <span class="tile-v tile-v--muted">Non calculée</span>
            <span class="tile-s">Réglage « Score de qualité »</span>
          {/if}
        </div>
        <div class="tile tile--source">
          <span class="tile-k">Source</span>
          {#if result.source_action}
            <span class="tile-v">{SOURCE_OUTCOME_LABEL[result.source_action.outcome]}</span>
            <span class="tile-s" title={result.source_action.target ?? result.source_action.message}>{result.source_action.message}</span>
          {:else}
            <span class="tile-v tile-v--muted">Conservée</span>
            <span class="tile-s">Aucune action configurée</span>
          {/if}
          {#if !sourceGone}
            <div class="tile-actions" role="group" aria-label="Action sur la source">
              {#if pending}
                <span class="confirm-q">{laterConfirmText(pending, encoder.sourceMoveDir)}</span>
                <button type="button" class="mini mini--go" onclick={confirmLater} disabled={busy}>{busy ? "…" : "Confirmer"}</button>
                <button type="button" class="mini" onclick={() => (pending = null)} disabled={busy}>Annuler</button>
              {:else}
                <button type="button" class="mini" onclick={() => (pending = "move")} disabled={!canLater}
                  title={laterBlocked ?? `Déplacer la source vers « ${moveDir} » (sans réencoder)`}>
                  <FolderInput class="w-3 h-3" /> Déplacer
                </button>
                <button type="button" class="mini" onclick={() => (pending = "trash")} disabled={!canLater}
                  title={laterBlocked ?? "Mettre la source à la corbeille Windows (sans réencoder). Un fichier plus gros que la corbeille du disque, ou sur un disque réseau / amovible, peut être supprimé définitivement par Windows."}>
                  <Trash2 class="w-3 h-3" /> Corbeille
                </button>
              {/if}
            </div>
          {/if}
        </div>
      </div>

      <!-- Critères par thème -->
      {#each groups as g (g.id)}
        {@const anomalies = g.checks.filter((c) => c.status !== "ok")}
        {@const oks = g.checks.filter((c) => c.status === "ok")}
        {#if anomalies.length > 0 || okOpen}
          <section class="group">
            <h4 class="group-title">
              <span class="dot dot--{g.worst}" aria-hidden="true"></span>{g.label}
              <span class="group-n">{g.checks.length - oks.length > 0 ? `${anomalies.length} à voir · ` : ""}{oks.length} OK</span>
            </h4>
            <ul class="rows">
              {#each anomalies as c (c.id)}
                <li class="row row--{c.status}">
                  <span class="ic ic--{c.status}" aria-hidden="true">{VERIFY_STATUS_ICON[c.status]}</span>
                  <div class="row-main">
                    <span class="row-label">{VERIFY_CHECK_LABEL[c.id] ?? c.id}</span>
                    <span class="row-msg">{c.message}</span>
                    {#if c.expected || c.actual}
                      <div class="cmp">
                        <span class="cmp-k">Attendu</span><span class="cmp-v">{c.expected || "—"}</span>
                        <span class="cmp-k">Constaté</span><span class="cmp-v cmp-v--{c.status}">{c.actual || "—"}</span>
                      </div>
                    {/if}
                  </div>
                </li>
              {/each}
              {#if okOpen}
                {#each oks as c (c.id)}
                  <li class="row row--ok">
                    <span class="ic ic--ok" aria-hidden="true">✓</span>
                    <div class="row-main row-main--inline">
                      <span class="row-label">{VERIFY_CHECK_LABEL[c.id] ?? c.id}</span>
                      <span class="row-msg">{c.message}</span>
                    </div>
                  </li>
                {/each}
              {/if}
            </ul>
          </section>
        {/if}
      {/each}

      {#if !okOpen}
        <button type="button" class="more" onclick={() => (showOk = true)}>Afficher les {tally.ok} critères OK</button>
      {:else if showOk && (tally.warning > 0 || tally.failed > 0)}
        <button type="button" class="more" onclick={() => (showOk = false)}>Masquer les critères OK</button>
      {/if}
    {/if}
  </div>

  <div class="actions">
    <span class="hint">← → pour changer de fichier</span>
    <div class="actions-right">
      <button type="button" class="act-btn" onclick={copyReport} disabled={!report}>
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier<span class="opt">&nbsp;le rapport</span>{/if}
      </button>
      <button type="button" class="act-btn" onclick={reveal} disabled={!result?.path} title="Afficher le fichier encodé dans l'explorateur">
        <FolderOpen class="w-3 h-3" /> <span class="opt">Ouvrir le&nbsp;</span>dossier
      </button>
    </div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 9968; background: color-mix(in srgb, #000 28%, transparent); }
  .win {
    position: fixed; z-index: 9969; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px);
    container: vr / inline-size;
    background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex; flex-direction: column; overflow: hidden;
    animation: vr-in calc(0.12s * var(--motion-scale, 1)) ease-out backwards;
  }
  @keyframes vr-in { from { opacity: 0; } to { opacity: 1; } }

  .titlebar { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: var(--modal-titlebar-h); padding: 0 5px 0 10px; background: var(--color-surface); border-bottom: 1px solid var(--color-border); flex-shrink: 0; user-select: none; cursor: grab; }
  .titlebar:active { cursor: grabbing; }
  .titlebar-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
  .win-icon { width: var(--modal-icon-size); height: var(--modal-icon-size); border-radius: var(--radius-xs); display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid transparent; }
  .win-icon--ok      { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 14%, transparent); border-color: color-mix(in srgb, var(--color-success) 28%, transparent); }
  .win-icon--warning { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 14%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .win-icon--failed  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 14%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 28%, transparent); }
  .win-title { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .win-btn { width: var(--modal-close-size); height: var(--modal-close-size); display: inline-flex; align-items: center; justify-content: center; border: none; background: transparent; color: var(--color-subtext); cursor: pointer; border-radius: var(--radius-xs); flex-shrink: 0; }
  .win-btn:hover:not(:disabled) { background: var(--color-panel2); color: var(--color-text); }
  .win-btn:disabled { opacity: 0.35; cursor: not-allowed; }
  .win-btn--close:hover { background: #c42b1c !important; color: #fff !important; }

  .nav { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 10px; border-bottom: 1px solid var(--color-border); background: var(--color-surface); flex-shrink: 0; }
  .seg { display: inline-flex; border: 1px solid var(--color-border); border-radius: var(--radius-sm); overflow: hidden; background: var(--color-panel); }
  .seg-btn { padding: 3px 10px; border: none; background: transparent; cursor: pointer; color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500; white-space: nowrap; }
  .seg-btn + .seg-btn { border-left: 1px solid var(--color-border); }
  .seg-btn b { font-family: var(--font-mono), monospace; font-weight: 600; margin-left: 3px; }
  .seg-btn:hover:not(:disabled):not(.seg-btn--on) { color: var(--color-text); }
  .seg-btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .seg-btn--on { color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel)); }
  .seg-btn--on.seg-btn--warning { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, var(--color-panel)); }
  .seg-btn--on.seg-btn--failed  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel)); }
  .pager { display: inline-flex; align-items: center; gap: 2px; }
  .pager-n { min-width: 3.2rem; text-align: center; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext); }

  .win-body > * { flex-shrink: 0; } /* sans ça, les blocs (overflow:hidden) sont écrasés au lieu de défiler */
  .win-body { flex: 1; min-height: 0; padding: 10px 12px; overflow: auto; display: flex; flex-direction: column; gap: 10px; scrollbar-width: thin; scrollbar-color: var(--color-border) transparent; }
  .state-msg { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); opacity: 0.7; text-align: center; padding: 16px 0; margin: 0; }

  .hero { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: var(--radius-sm); border: 1px solid transparent; }
  .hero--ok      { background: color-mix(in srgb, var(--color-success) 9%, transparent); border-color: color-mix(in srgb, var(--color-success) 26%, transparent); }
  .hero--warning { background: color-mix(in srgb, var(--color-warning) 10%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .hero--failed  { background: color-mix(in srgb, var(--color-danger) 9%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 26%, transparent); }
  .hero-icon { width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-family: var(--font-mono), monospace; font-weight: 700; flex-shrink: 0; }
  .hero--ok .hero-icon      { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 18%, transparent); }
  .hero--warning .hero-icon { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 18%, transparent); }
  .hero--failed .hero-icon  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 18%, transparent); }
  .hero-text { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
  .hero-text strong { font-size: var(--fs-sm); color: var(--color-text); }
  .hero-text span { font-size: var(--fs-xs); color: var(--color-subtext); }
  .tally { display: inline-flex; gap: 5px; }
  .t { padding: 2px 7px; border-radius: var(--radius-full, 999px); font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; border: 1px solid transparent; }
  .t--ok      { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 11%, transparent); border-color: color-mix(in srgb, var(--color-success) 25%, transparent); }
  .t--warning { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, transparent); border-color: color-mix(in srgb, var(--color-warning) 28%, transparent); }
  .t--failed  { color: var(--color-danger);  background: color-mix(in srgb, var(--color-danger) 11%, transparent);  border-color: color-mix(in srgb, var(--color-danger) 25%, transparent); }
  .t--zero { opacity: 0.35; }

  .tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .tile { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; min-width: 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); }
  .tile-k { font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--color-subtext2); }
  .tile-v { font-family: var(--font-mono), monospace; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile-v--muted { color: var(--color-subtext); font-weight: 500; }
  .tile-s { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 4px; }
  .confirm-q { flex: 1 1 100%; font-size: var(--fs-2xs); color: var(--color-text); }
  .mini { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; border-radius: var(--radius-xs); border: 1px solid var(--color-border); background: transparent; color: var(--color-subtext); font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; cursor: pointer; white-space: nowrap; }
  .mini:hover:not(:disabled) { border-color: var(--color-accent); color: var(--color-accent); }
  .mini:disabled { opacity: 0.4; cursor: not-allowed; }
  .mini--go { color: var(--color-warning); border-color: color-mix(in srgb, var(--color-warning) 45%, transparent); }
  .mini--go:hover:not(:disabled) { border-color: var(--color-warning); color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, transparent); }

  .group { border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); overflow: hidden; }
  .group-title { display: flex; align-items: center; gap: 7px; margin: 0; padding: 7px 10px; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); border-bottom: 1px solid var(--color-border); }
  .group-n { margin-left: auto; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 500; color: var(--color-subtext2); }
  .dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
  .dot--ok { background: var(--color-success); } .dot--warning { background: var(--color-warning); } .dot--failed { background: var(--color-danger); }
  .rows { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: flex-start; gap: 9px; padding: 7px 10px; font-size: var(--fs-xs); line-height: 1.45; }
  .row + .row { border-top: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent); }
  .row--warning { background: color-mix(in srgb, var(--color-warning) 5%, transparent); }
  .row--failed  { background: color-mix(in srgb, var(--color-danger) 6%, transparent); }
  .ic { flex-shrink: 0; width: 16px; text-align: center; font-family: var(--font-mono), monospace; font-weight: 700; }
  .ic--ok { color: var(--color-success); } .ic--warning { color: var(--color-warning); } .ic--failed { color: var(--color-danger); }
  .row-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
  .row-main--inline { flex-direction: row; gap: 8px; align-items: baseline; flex-wrap: wrap; }
  .row-label { font-weight: 600; color: var(--color-text); }
  .row-msg { color: var(--color-subtext); overflow-wrap: anywhere; }
  .cmp { display: grid; grid-template-columns: auto 1fr; gap: 1px 10px; margin-top: 3px; padding: 5px 8px; border-radius: var(--radius-xs); background: var(--color-panel); border: 1px solid var(--color-border); }
  .cmp-k { font-size: var(--fs-2xs); color: var(--color-subtext2); text-transform: uppercase; letter-spacing: 0.05em; }
  .cmp-v { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .cmp-v--warning { color: var(--color-warning); } .cmp-v--failed { color: var(--color-danger); }

  .more { align-self: center; padding: 4px 12px; border: 1px dashed var(--color-border); border-radius: var(--radius-sm); background: transparent; color: var(--color-subtext); font-size: var(--fs-xs); cursor: pointer; }
  .more:hover { color: var(--color-accent); border-color: var(--color-accent); }

  .actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 10px; border-top: 1px solid var(--color-border); background: var(--color-surface); flex-shrink: 0; }
  .hint { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext); opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .actions-right { display: flex; align-items: center; gap: 6px; }
  .act-btn { display: inline-flex; align-items: center; gap: 4px; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600; padding: 4px 8px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: transparent; color: var(--color-subtext); cursor: pointer; white-space: nowrap; }
  .act-btn:hover:not(:disabled) { border-color: var(--color-accent); color: var(--color-accent); }
  .act-btn:disabled { opacity: 0.4; cursor: not-allowed; }
   /* ── Petites fenêtres : on suit la largeur réelle du panneau (redimensionnable) ── */
  @container vr (max-width: 540px) {
    .tiles { grid-template-columns: 1fr; gap: 6px; }
    .tile { display: grid; grid-template-columns: 4.6rem minmax(0, 1fr); column-gap: 8px; align-items: baseline; padding: 6px 9px; }
    .tile-k { grid-row: 1 / span 2; }
    .tile > :not(.tile-k) { grid-column: 2; }
    .tile-actions { margin-top: 2px; }
    .hero { gap: 9px; padding: 8px 10px; }
    .hero-icon { width: 24px; height: 24px; }
  }
  @container vr (max-width: 440px) {
    .nav { padding: 5px 8px; gap: 6px; }
    .seg-btn { padding: 3px 7px; }
    .pager-n { min-width: 2.6rem; }
    .win-body { padding: 8px; gap: 8px; }
    .hero { flex-wrap: wrap; }
    .tally { margin-left: 34px; }
    .row { padding: 6px 8px; gap: 7px; }
    .hint, .opt { display: none; }
    .actions { justify-content: flex-end; }
    .actions-right { width: 100%; }
    .act-btn { flex: 1; justify-content: center; }
  }
  @media (max-height: 520px) {
    .win-body { gap: 6px; padding: 6px 8px; }
    .hero { padding: 6px 10px; }
    .hint { display: none; }
    .actions { padding: 4px 8px; }
  }
  :is(.seg-btn, .more, .act-btn, .win-btn, .mini):focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }
</style>
