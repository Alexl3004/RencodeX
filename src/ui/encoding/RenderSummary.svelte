<!--
  RenderSummary — colonne de droite du panneau Lot (LotPanel), à côté du tableau du lot.
  Maquette L1-16 (encodage en cours) :
    · « Bilan en direct » : Économisé (« 748 Mo sur ≈ 2,7 Go »), Vitesse moyenne, Fin estimée ; Échecs s'il y en a ;
    · « Et maintenant » : « À la fin de la file » (action de fin, appliquée tout de suite, suit aussi `/fin` sur Discord).
    Gardé en plus de la maquette, en tête : l'image de la source à la position atteinte (rafraîchie ~10 s) et ses
    bascules anti-spoil (flouter, masquer → affiche de l'œuvre si détectée).
  Maquette L1-17 (lot terminé) :
    · « Bilan » : Taille (« 4,9 Go → 2,2 Go »), Économisé (« 2,7 Go · −56 % »), Vérification, Qualité ;
    · « Et maintenant » : Ouvrir le dossier, Retirer les terminés ; gardés : Réessayer les échecs, rapport du premier
      fichier à vérifier, export du rapport de vérification du lot.
  Mêmes calculs et mêmes commandes que la fenêtre « Synthèse du lot ».
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { EyeOff, FileSearch, FolderOpen, ImageOff, RotateCcw, Trash2 } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { retryCounts, retryNoun, retryTitle } from "#lib/encoding/retryLabel";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { toTimestamp } from "#lib/inspector/previewModel";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";
  import { buildBatchSummary } from "#lib/stores/encoding/batchSummary";
  import { summarizeQuality } from "#lib/stores/encoding/qualityMetric";
  import { hasAnyReport, VERIFY_EXPORT_FORMATS, VERIFY_EXPORT_MIME_LABEL, type VerifyExportFormat } from "#lib/stores/encoding/verifyExport";
  import { saveVerifyExport } from "#lib/stores/encoding/verifyExportSave";
  import { outputName } from "#lib/stores/encoding/progressView";
  import { bilan, outputFolder } from "#lib/encoding/renderModel";
  import { clock } from "#lib/encoding/batchTimeline";
  import { revealPath } from "#lib/revealPath";
  import { formatSize, frNum } from "#lib/utils";
  import type { AppFile, FileResult } from "#lib/stores/types";

  const files = $derived.by(() => {
    const paths = batchRun.paths;
    return paths ? encoder.files.filter((f) => paths.has(f.path)) : [];
  });
  const b = $derived(bilan(files));

  // ── En cours : bilan en direct ──
  /** Économie estimée sur le lot entier (source totale − sortie estimée) ; `null` sans fichier terminé. */
  const savedTotal = $derived(b.outputMb !== null ? files.reduce((s, f) => s + (f.size_mb > 0 ? f.size_mb : 0), 0) - b.outputMb : null);
  /** Vitesse moyenne : durée vidéo des terminés ÷ leur temps d'encodage ; avant le premier terminé, la vitesse actuelle. */
  const avgSpeed = $derived.by(() => {
    const done = files.filter((f) => f.status === "done" && f.result && f.result.encode_secs > 0 && f.duration_secs > 0);
    const enc = done.reduce((s, f) => s + f.result!.encode_secs, 0);
    if (enc > 0) return done.reduce((s, f) => s + f.duration_secs, 0) / enc;
    const sp = encoder.progress?.speed ?? 0;
    return sp > 0.05 ? sp : null;
  });
  const endMs = $derived(batchRun.timeline?.timed ? batchRun.timeline.endMs : null);

  // Action de fin de file (pendant le lot seulement) : appliquée tout de suite, suit aussi `/fin` sur Discord.
  const endOptions = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ value: o.id, label: o.label })));
  function setEnd(v: EndActionId) {
    endAction.set(v).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
  }

  // ── Image de la source à la position atteinte (rafraîchie ~10 s, jamais plus d'une demande à la fois) ──
  const runPath = $derived(batchRun.timeline?.blocks.find((x) => x.state === "run")?.path ?? null);
  const cur = $derived<AppFile | null>(runPath ? (encoder.files.find((f) => f.path === runPath) ?? null) : null);
  let frame = $state<string | null>(null);
  let frameSec = $state(0);
  $effect(() => {
    const f = cur;
    // Aperçu masqué (anti-spoil) : aucune image demandée.
    if (!f || spoilerGuard.renderHidden) { frame = null; return; }
    let alive = true;
    let busy = false;
    const grab = async () => {
      if (busy || !alive) return;
      busy = true;
      const sec = Math.max(1, Math.floor((f.duration_secs || 0) * ((encoder.progress?.percent ?? 0) / 100)));
      try {
        const src = toJpegDataUri(await invoke<string>("generate_thumbnail", { path: f.path, timestamp: toTimestamp(sec) }));
        if (alive) { frame = src; frameSec = sec; }
      } catch { /* aperçu indisponible : l'image précédente reste */ }
      busy = false;
    };
    void grab();
    const id = setInterval(() => void grab(), 10_000);
    return () => { alive = false; clearInterval(id); };
  });
  // Anti-spoil : aperçu masqué → affiche TMDB de l'œuvre si détectée, sinon pas d'image.
  const coverRef = $derived(cur ? workTmdbRef([cur]) : null);
  const coverState = $derived(posters.get(coverRef));
  let coverFailed = $state<string | null>(null);
  const coverUrl = $derived(coverState?.status === "ok" && coverState.url !== coverFailed ? coverState.url : null);
  $effect(() => { if (coverRef && spoilerGuard.renderHidden) posters.request(coverRef); });
  const showFrame = $derived(!spoilerGuard.renderHidden || !!coverUrl);
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // ── Lot terminé ──
  const isBilan = $derived(renderView.isBilan);
  const summary = $derived(isBilan ? encoder.summary : null);
  const sv = $derived(summary ? buildBatchSummary(summary) : null);
  const folder = $derived(summary ? outputFolder(summary.files.filter((r) => r.status === "ok").map((r) => r.output_path ?? "")) : null);
  const verified = $derived(summary ? summary.files.filter((r) => r.verify) : []);
  const verifiedOk = $derived(verified.filter((r) => r.verify?.status === "ok").length);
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
  const qDigits = $derived(quality?.metric === "ssim" ? 3 : 1);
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

<aside class="rs" aria-label={isBilan ? "Bilan du lot" : "Bilan en direct"}>
  {#if isBilan}
    {#if summary && sv}
      <section class="rs-sec">
        <h3 class="rs-title">Bilan</h3>
        <dl class="rs-kv">
          <div><dt>Taille</dt><dd>{formatSize(summary.total_original_mb)} → {formatSize(summary.total_encoded_mb)}</dd></div>
          <!-- Lot plus lourd que la source : « Espace perdu », en alerte, plutôt qu'un « gain » précédé d'un « + ». -->
          <div><dt>{sv.savedMb < 0 ? "Espace perdu" : "Économisé"}</dt>
            <dd class="rs-strong" class:rs-ok={sv.savedMb > 0} class:rs-warn={sv.savedMb < 0}>{formatSize(Math.abs(sv.savedMb))}{sv.gainPct === null ? "" : ` · ${sv.gainPct >= 0 ? "−" : "+"}${frNum(Math.abs(sv.gainPct), 0)} %`}</dd></div>
          {#if verified.length > 0}
            <div><dt>Vérification</dt><dd class:rs-warn={verifiedOk < verified.length}>{verifiedOk} sur {verified.length} conforme{verifiedOk > 1 ? "s" : ""}</dd></div>
          {/if}
          {#if quality}
            <div title={`${quality.count} fichier${quality.count > 1 ? "s" : ""} noté${quality.count > 1 ? "s" : ""} · min ${frNum(quality.min, qDigits)} · max ${frNum(quality.max, qDigits)}`}>
              <dt>Qualité</dt><dd>{quality.metric.toUpperCase()} moyen {frNum(quality.mean, qDigits)}</dd></div>
          {/if}
        </dl>
      </section>
    {/if}
    <section class="rs-sec">
      <h3 class="rs-title">Et maintenant</h3>
      <div class="rs-actions">
        <Button variant="secondary" disabled={!folder} onclick={() => folder && void revealPath(folder.dir)}
          title={folder ? `${folder.dir}${folder.multiple ? " (plusieurs dossiers)" : ""}` : "Aucun fichier produit"}>
          <FolderOpen class="ico" aria-hidden="true" />Ouvrir le dossier
        </Button>
        {#if retryable > 0}
          <Button variant="ghost" onclick={retry} title={retryTitle(retryC)}>
            <RotateCcw class="ico" aria-hidden="true" />Réessayer ({retryNoun(retryC)})
          </Button>
        {/if}
        {#if toCheck}
          <Button variant="ghost" onclick={openReport} title="Ouvrir le rapport de vérification dans l'inspecteur">
            <FileSearch class="ico" aria-hidden="true" />Rapport de {toCheckName}
          </Button>
        {/if}
        {#if doneCount > 0}
          <Button variant="ghost" onclick={clearDone} title="Retire de la file les fichiers terminés (annulable avec Ctrl+Z)">
            <Trash2 class="ico" aria-hidden="true" />Retirer les terminés
          </Button>
        {/if}
      </div>
    </section>
    {#if exportable}
      <section class="rs-sec">
        <h3 class="rs-title">Rapport de vérification</h3>
        <div class="rs-export" role="group" aria-label="Exporter le rapport de vérification du lot">
          {#each VERIFY_EXPORT_FORMATS as f}
            <Button size="sm" onclick={() => exportReport(f)} disabled={exporting !== null} title={`Exporter en ${VERIFY_EXPORT_MIME_LABEL[f]}`}>
              {exporting === f ? "…" : VERIFY_EXPORT_MIME_LABEL[f]}
            </Button>
          {/each}
        </div>
      </section>
    {/if}
  {:else}
    {#if cur}
      <!-- Gardé (absent de la maquette) : image de la source et bascules anti-spoil. -->
      <section class="rs-sec rs-sec--preview">
        {#if showFrame}
          <div class="rs-frame">
            {#if spoilerGuard.renderHidden && coverUrl}
              <img use:fadeIn class="rs-cover" src={coverUrl} alt="Affiche de l'œuvre" draggable="false" onerror={() => (coverFailed = coverUrl)} />
            {:else if frame}
              <img class:rs-veiled={spoilerGuard.blur} src={frame} alt="Image de la source à {mmss(frameSec)}{spoilerGuard.blur ? ' (floutée)' : ''}" draggable="false" />
              <span class="rs-chip">{mmss(frameSec)} / {mmss(cur.duration_secs)}</span>
            {/if}
          </div>
        {/if}
        <div class="rs-tools">
          <span class="rs-tools-label">Aperçu</span>
          <Button size="sm" variant="ghost" class="rs-tool" aria-pressed={spoilerGuard.blur} disabled={spoilerGuard.renderHidden}
            title={spoilerGuard.blur ? "Ne plus flouter l'aperçu" : "Flouter l'aperçu (anti-spoil)"}
            aria-label="Flouter l'aperçu" onclick={() => spoilerGuard.toggleBlur()}>
            <EyeOff class="ico" aria-hidden="true" />
          </Button>
          <Button size="sm" variant="ghost" class="rs-tool" aria-pressed={spoilerGuard.renderHidden}
            title={spoilerGuard.renderHidden ? "Afficher l'aperçu" : "Masquer l'aperçu (affiche de l'œuvre si détectée)"}
            aria-label="Masquer l'aperçu" onclick={() => spoilerGuard.toggleRenderHidden()}>
            <ImageOff class="ico" aria-hidden="true" />
          </Button>
        </div>
      </section>
    {/if}
    <section class="rs-sec">
      <h3 class="rs-title">Bilan en direct</h3>
      <dl class="rs-kv rs-kv--live">
        <div title="Espace gagné sur les fichiers terminés, sur l'économie estimée du lot entier (taux de compression des terminés)">
          <dt>{b.savedMb < 0 ? "Espace perdu" : "Économisé"}</dt>
          <dd class:rs-warn={b.savedMb < 0}>{b.savedPct === null ? "—" : `${formatSize(Math.abs(b.savedMb))}${savedTotal !== null && savedTotal > 0 && b.savedMb >= 0 ? ` sur ≈ ${formatSize(savedTotal)}` : ""}`}</dd></div>
        <div><dt>Vitesse moyenne</dt><dd>{avgSpeed === null ? "—" : `${frNum(avgSpeed, 1)}×`}</dd></div>
        <div><dt>Fin estimée</dt><dd>{endMs ? clock(endMs) : "—"}</dd></div>
        {#if b.failed > 0}
          <div><dt>Échecs</dt><dd class="rs-err">{b.failed}</dd></div>
        {/if}
      </dl>
    </section>
    <section class="rs-sec">
      <h3 class="rs-title">Et maintenant</h3>
      <div class="rs-row">
        <span class="rs-row-label">À la fin de la file</span>
        <Select options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin de la file" />
      </div>
    </section>
  {/if}
</aside>

<style>
  /* Colonne de droite (maquettes L1-16 / L1-17) : sections séparées par un filet en retrait, titres courts en gras,
     paires libellé / valeur sur deux colonnes. */
  .rs { flex: none; width: var(--lot-side-w); min-height: 0; overflow: auto; display: flex; flex-direction: column; background: var(--color-layer-0); border-left: 1px solid var(--color-border); }
  .rs-sec { display: flex; flex-direction: column; gap: var(--sp-4); margin: 0 var(--sp-6); padding: var(--sp-6) 0; border-bottom: 1px solid var(--color-border); }
  .rs-sec:last-child { border-bottom: 0; }
  .rs-title { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .rs-kv { display: flex; flex-direction: column; gap: var(--sp-3); margin: 0; }
  .rs-kv div { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: baseline; gap: var(--sp-3); }
  .rs-kv dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rs-kv dd { margin: 0; font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* En direct, les valeurs sont en gras (maquette L1-16) ; au bilan, seul « Économisé » l'est (L1-17). */
  .rs-kv--live dd, .rs-strong { font-weight: 600; }
  .rs-ok { color: var(--color-success) !important; }
  .rs-err { color: var(--color-danger) !important; }
  .rs-warn { color: var(--color-warning) !important; }
  .rs-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: center; gap: var(--sp-3); }
  .rs-row-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rs-actions { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); }
  .rs-export { display: flex; gap: var(--sp-2); flex-wrap: wrap; }

  /* Aperçu de la source (gardé) : image 16:9, puis libellé et bascules anti-spoil. */
  .rs-sec--preview { gap: var(--sp-3); }
  .rs-frame { position: relative; aspect-ratio: 16 / 9; border-radius: var(--r-card); overflow: hidden; background: var(--color-track); }
  .rs-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* Anti-spoil : image floutée (agrandie pour cacher le bord flou) ; affiche centrée, entière, sur la piste. */
  .rs-frame img.rs-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .rs-frame img.rs-cover { object-fit: contain; }
  .rs-chip { position: absolute; left: var(--sp-4); bottom: var(--sp-4); padding: var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; }
  .rs-tools { display: flex; align-items: center; gap: var(--sp-2); }
  .rs-tools-label { flex: 1 1 auto; font-size: var(--fs-xs); color: var(--color-subtext); }
  .rs-tools :global(.rs-tool) { padding: var(--sp-2); min-width: 0; }
</style>
