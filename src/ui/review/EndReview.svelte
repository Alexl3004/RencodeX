<!--
  EndReview — revue de fin de lot, affichée À LA PLACE de la file (colonne centrale), comme la revue avant encodage dont
  elle reprend la grammaire (bandeau à chiffres, deux groupes en carte, points d'attention, tableau du lot) ; l'inspecteur
  reste à droite. Remplace l'ancienne fenêtre « Synthèse du lot » ET le mode « Lot terminé » du panneau Lot : une seule
  surface pour le bilan.
    · bandeau : « Lot terminé » (ou interrompu / annulé), chiffres du lot, « Retour à la file » (Échap), « Ouvrir le dossier » ;
    · Bilan (taille, économisé, vérification, vitesse, qualité) et Et maintenant (réessayer, retirer, exporter le rapport) ;
    · Machine : températures et utilisation moyennes pendant le lot, pauses exclues (absent d'un bilan plus ancien) ;
    · À traiter : un point par échec ou avertissement, avec son action (Réessayer / Voir le rapport) ;
    · le lot, fichier par fichier (problèmes d'abord), avec la destination réelle de chaque sortie (Ctrl+clic : l'Explorateur
      sur le fichier, comme dans « Lot en cours ») ; un clic sur un nom montre le fichier dans l'inspecteur,
      ↑ ↓ Début Fin parcourent le tableau, Entrée ou double-clic reviennent à la file sur le fichier ; clic droit / Maj+F10 :
      menu du fichier (celui de la file) ; icône de dossier en bout de ligne, au survol et au clavier.
  Ouverte par le store d'encodage en fin de lot (réglage « Synthèse de fin ») ou par « Synthèse » dans la barre du bas
  (`batchSummaryUi`). Ne calcule rien de métier : mêmes modèles que l'ancienne synthèse (buildBatchSummary, export…).
-->
<script lang="ts">
  import { CircleAlert, CircleCheck, CircleMinus, FileSearch, FolderOpen, ListX, RotateCcw, SkipForward, Trash2, TriangleAlert } from "@lucide/svelte";
  import { isUsable } from "#lib/stores/encoding/resultVerdict";
  import { sizeGuardTooltip, VIDEO_KEPT_LABEL } from "#lib/stores/encoding/sizeGuard";
  import { gainLabel, gainPercent } from "#lib/stores/encoding/sampleEncode";
  import type { Component } from "svelte";
  import { Button } from "#components/base";
  import ShowInspectorButton from "#components/inspector/ShowInspectorButton.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { retryCounts, retryNoun, retryTitle } from "#lib/encoding/retryLabel";
  import { originalsNote, trashableOriginals } from "#lib/stores/encoding/sourceAction";
  import { applySourceActionLater } from "#lib/stores/encoding/sourceActionLater";
  import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { buildBatchSummary, type BatchRowKind } from "#lib/stores/encoding/batchSummary";
  import { summarizeQuality } from "#lib/stores/encoding/qualityMetric";
  import { hasAnyReport, VERIFY_EXPORT_FORMATS, VERIFY_EXPORT_MIME_LABEL, type VerifyExportFormat } from "#lib/stores/encoding/verifyExport";
  import { saveVerifyExport } from "#lib/stores/encoding/verifyExportSave";
  import { lotResultText, outputName } from "#lib/stores/encoding/progressView";
  import { dirOf, durText, outputFolder } from "#lib/encoding/renderModel";
  import { tailPath } from "#lib/review/reviewView";
  import { clock } from "#lib/encoding/batchTimeline";
  import { isOpenClick, OPEN_FOLDER_HINT, revealPath } from "#lib/revealPath";
  import { shortcutsStore } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { formatSize, frNum } from "#lib/utils";
  import { cleanupNote } from "#lib/encoding/cancelCleanup";
  import { machineSummaryRows } from "#lib/encoding/machineView";
  import type { FileResult } from "#lib/stores/types";

  const KIND_ICON: Record<BatchRowKind, Component<any>> = {
    ok: CircleCheck, optimized: CircleMinus, warning: TriangleAlert, suspect: TriangleAlert, error: CircleAlert, skipped: SkipForward, cancelled: CircleMinus,
  };
  const KIND_LABEL: Record<BatchRowKind, string> = {
    ok: "Terminé", optimized: VIDEO_KEPT_LABEL, warning: "À vérifier", suspect: "À vérifier", error: "Échec", skipped: "Ignoré", cancelled: "Annulé",
  };
  const plural = (n: number, one: string, many = one + "s") => `${n} ${n > 1 ? many : one}`;

  const summary = $derived(encoder.summary);
  /** Nom de sortie courant (celui de la file) plutôt que le nom brut du backend. */
  function nameOf(r: FileResult): string {
    const f = encoder.files.find((x) => x.path === r.path || x.filename === r.name);
    return f ? outputName(f) : r.name;
  }
  /** Nom court (« E05 ») pour les points d'attention ; à défaut, le nom de sortie. */
  function shortName(path: string, fallback: string): string {
    const f = encoder.files.find((x) => x.path === path);
    return f?.cleaned?.season_episode || fallback;
  }
  const view = $derived(summary ? buildBatchSummary(summary, nameOf) : null);
  const byPath = $derived(new Map((summary?.files ?? []).map((r) => [r.path, r] as const)));

  const title = $derived.by(() => {
    if (!view) return "Lot terminé";
    if (view.total > 0 && view.cancelledCount === view.total) return "Lot annulé";
    return view.cancelledCount > 0 ? "Lot interrompu" : "Lot terminé";
  });
  const folder = $derived(summary ? outputFolder(summary.files.filter((r) => r.status === "ok").map((r) => r.output_path ?? "")) : null);
  const verified = $derived(summary ? summary.files.filter((r) => r.verify) : []);
  const verifiedOk = $derived(verified.filter((r) => r.verify?.status === "ok").length);
  /** Vitesse moyenne : durée vidéo des fichiers encodés ÷ leur temps d'encodage. */
  const avgSpeed = $derived.by(() => {
    const done = (summary?.files ?? []).filter((r) => isUsable(r) && r.encode_secs > 0 && r.duration_secs > 0);
    const enc = done.reduce((s, r) => s + r.encode_secs, 0);
    return enc > 0 ? done.reduce((s, r) => s + r.duration_secs, 0) / enc : null;
  });
  const quality = $derived(summary ? summarizeQuality(summary.files) : null);
  const machineRows = $derived(summary?.machine ? machineSummaryRows(summary.machine) : []);
  const qDigits = $derived(quality?.metric === "ssim" ? 3 : 1);
  const toTreat = $derived(view ? view.rows.filter((r) => r.kind === "error" || r.kind === "suspect" || r.kind === "warning") : []);
  /** Fichier annulé dont le partiel n'a pas pu être supprimé : signalé avec son chemin, à retirer à la main. */
  const leftovers = $derived(view ? view.rows.flatMap((r) => {
    const c = r.kind === "cancelled" ? encoder.cancelCleanup.get(r.path) : undefined;
    return c && !c.deleted ? [{ path: r.path, name: r.name, partPath: c.partPath }] : [];
  }) : []);

  const retryable = $derived(encoder.files.filter(isRetryable).length);
  const retryC = $derived(retryCounts(encoder.files));
  /** Annulés de ce lot encore dans la file : l'action principale devient leur relance. */
  const cancelledPaths = $derived((summary?.files ?? []).map((r) => r.path)
    .filter((p) => encoder.files.some((f) => f.path === p && f.status === "cancelled")));
  const originals = $derived(view && view.cancelledCount > 0 ? originalsNote(summary?.files ?? []) : "");
  const doneCount = $derived(encoder.files.filter((f) => f.status === "done").length);
  const videoKept = $derived((summary?.files ?? []).filter((r) => r.status === "ok" && r.size_guard?.video_kept).length);
  const canRetry = (path: string) => {
    const f = encoder.files.find((x) => x.path === path);
    return !!f && isRetryable(f);
  };

  const exportable = $derived(summary ? hasAnyReport(summary) : false);
  let exporting = $state<VerifyExportFormat | null>(null);
  async function exportReport(format: VerifyExportFormat) {
    if (!summary || exporting) return;
    exporting = format;
    try { await saveVerifyExport(format, summary, nameOf); }
    finally { exporting = null; }
  }

  const close = () => batchSummaryUi.close();
  function retryAll() {
    if (encoder.encoding || retryable === 0) return;
    close(); // le lot suivant remplace ce bilan
    void encoder.retryFailed();
  }
  function relaunchCancelled() {
    if (encoder.encoding || cancelledPaths.length === 0) return;
    const paths = [...cancelledPaths];
    close();
    void encoder.encodeMany(paths);
  }
  function retryOne(path: string) {
    if (encoder.encoding) return;
    close();
    void encoder.retryFailed([path]);
  }
  /** Retire les fichiers terminés de la file (même comportement que le clic droit sur le filtre « Terminés »). */
  function clearDone() {
    const paths = encoder.files.filter((f) => f.status === "done").map((f) => f.path);
    if (paths.length === 0) return;
    encoder.removeFiles(paths);
    encoder.log(`${paths.length} ${paths.length > 1 ? "fichiers terminés retirés" : "fichier terminé retiré"} de la liste`, "info");
  }
  /** Originaux que l'on peut mettre à la Corbeille : seulement si leur nouvelle vidéo est vérifiée. Jamais fait sans demander. */
  const trashable = $derived(trashableOriginals(encoder.files, new Set((summary?.files ?? []).map((r) => r.path))));
  let trashing = $state(false);
  async function trashOriginals() {
    if (trashing || encoder.encoding) return;
    trashing = true;
    try {
      // État réel du disque au moment de demander : sans sortie, l'original n'est pas proposé.
      const here = new Set(await invoke<string[]>("check_paths_exist", { paths: trashable.flatMap((f) => [f.path, f.result!.output_path!]) }));
      const list = trashable.filter((f) => here.has(f.path) && here.has(f.result!.output_path!));
      if (list.length === 0) { notice.show("Aucun original à mettre à la Corbeille : fichiers ou nouvelles vidéos introuvables"); return; }
      const freed = formatSize(list.reduce((s, f) => s + f.size_mb, 0));
      const ok = await clearConfirm.ask("originals", list.length, `${freed} seront libérés une fois la Corbeille vidée. Un fichier trop gros pour elle reste à sa place.`,
        { items: list.map((f) => `${f.filename} · ${formatSize(f.size_mb)}`) });
      if (!ok) return;
      let done = 0;
      for (const f of list) if ((await applySourceActionLater(f.path, "trash", "", true))?.outcome === "trashed") done++;
      const kept = list.length - done;
      notice.show(`${plural(done, "original mis", "originaux mis")} à la Corbeille${kept > 0 ? ` · ${kept} resté${kept > 1 ? "s" : ""} en place (voir Activité)` : ""}`);
    } finally { trashing = false; }
  }
  function openReport(path: string) {
    inspector.showVerification(path);
  }
  function focus(path: string) {
    inspector.setFocusedPath(path);
  }
  /** Destination : Ctrl+clic ouvre l'Explorateur sur le fichier encodé ; un clic simple montre le fichier dans l'inspecteur. */
  function onDestClick(e: MouseEvent, path: string, output: string) {
    if (isOpenClick(e)) { void revealPath(output); return; }
    focus(path);
  }
  /** Clic droit / Maj+F10 : le menu du fichier, comme dans la file. Fichier retiré de la file : pas de menu à lui. */
  function onTableCtx(e: MouseEvent) {
    const path = (e.target as Element | null)?.closest<HTMLElement>("[data-er-row]")?.dataset.erRow;
    if (!path || !encoder.files.some((f) => f.path === path)) return;
    e.preventDefault();
    focus(path);
    window.dispatchEvent(new CustomEvent("queue:file-menu", { detail: { x: e.clientX, y: e.clientY, path } }));
  }
  /** Entrée : retour à la file, sur ce fichier. */
  function showInQueue(path: string) {
    inspector.setFocusedPath(path);
    close();
  }

  // Clavier dans le tableau (comme le panneau Lot) : un seul arrêt Tab (ligne courante), ↑ ↓ Début Fin déplacent la
  // ligne et l'inspecteur suit, Entrée revient à la file sur le fichier.
  let tableEl = $state<HTMLDivElement | null>(null);
  const tabRow = $derived(
    view?.rows.find((r) => r.path === inspector.focusedPath)?.path ?? view?.rows[0]?.path ?? null,
  );
  function onRowKey(e: KeyboardEvent, path: string) {
    if (!view || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = view.rows;
    const i = rows.findIndex((r) => r.path === path);
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(rows.length - 1, i + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else if (e.key === "Enter") { e.preventDefault(); showInQueue(path); return; }
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const target = rows[next].path;
    focus(target);
    const el = tableEl?.querySelector<HTMLElement>(`[data-er-path="${CSS.escape(target)}"]`);
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  }

  // Échap : retour à la file (sauf saisie en cours, menu ou fenêtre ouverts, capture d'un raccourci).
  function overlayOpen(): boolean {
    // Seulement les surfaces visibles : la liste de la file (role="listbox") reste montée, masquée, sous la synthèse.
    const found = document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"], [aria-modal="true"], [data-surface="palette"]');
    return Array.from(found).some((el) => el.checkVisibility());
  }
  function textFocused(): boolean {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return false;
    if (el instanceof HTMLTextAreaElement || el.isContentEditable) return true;
    return el instanceof HTMLInputElement && !["checkbox", "radio", "button", "range"].includes(el.type);
  }
  function onKey(e: KeyboardEvent) {
    if (shortcutsStore.capturing || e.repeat || overlayOpen() || textFocused()) return;
    if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }
  $effect(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
</script>

{#if summary && view}
<section class="rv" aria-label="Revue de fin de lot">
  <header class="rv-head">
    <h2 class="rv-title">{title}</h2>
    <dl class="rv-stats">
      <div><dt>Fichiers</dt><dd>{lotResultText(view.okCount + view.warningCount, view.total, view.optimizedCount, view.suspectCount)}</dd></div>
      <div><dt>{view.savedMb < 0 ? "Espace perdu" : "Économisé"}</dt>
        <dd class:rv-ok={view.savedMb > 0} class:rv-warn={view.savedMb < 0}>{formatSize(Math.abs(view.savedMb))}{view.gainPct === null ? "" : ` · ${view.gainPct >= 0 ? "−" : "+"}${frNum(Math.abs(view.gainPct), 0)} %`}</dd></div>
      <div><dt>Durée</dt><dd>{view.totalSecs > 0 ? durText(view.totalSecs) : "—"}</dd></div>
      {#if batchRun.endedAt !== null}<div><dt>Terminé à</dt><dd>{clock(batchRun.endedAt)}</dd></div>{/if}
    </dl>
    <div class="rv-actions">
    <Button size="md" onclick={close} title="Revenir à la file (Échap)">Retour à la file</Button>
    {#if cancelledPaths.length > 0}
      <Button size="md" variant="primary" disabled={encoder.encoding} onclick={relaunchCancelled} title="Reprendre le lot avec les fichiers annulés">
        <RotateCcw class="ico" aria-hidden="true" />{cancelledPaths.length > 1 ? `Relancer les ${cancelledPaths.length} fichiers annulés` : "Relancer le fichier annulé"}
      </Button>
    {/if}
    <Button size="md" variant={cancelledPaths.length > 0 ? "secondary" : "primary"} disabled={!folder} onclick={() => folder && void revealPath(folder.dir)}
      title={folder ? `${folder.dir}${folder.multiple ? " (plusieurs dossiers)" : ""}` : "Aucun fichier produit"}>
      <FolderOpen class="ico" aria-hidden="true" />Ouvrir le dossier
    </Button>
    <ShowInspectorButton />
    </div>
  </header>

  <div class="rv-scroll">
    <div class="rv-settings">
      <div class="rv-group" role="group" aria-labelledby="er-g1">
        <span class="rv-group-title" id="er-g1">Bilan</span>
        <div class="rv-set"><span>Taille</span><span class="rv-val">{summary.total_original_mb > 0 ? `${formatSize(summary.total_original_mb)} → ${formatSize(summary.total_encoded_mb)}` : "—"}</span></div>
        <div class="rv-set"><span>{view.savedMb < 0 ? "Espace perdu" : "Économisé"}</span>
          <span class="rv-val rv-strong" class:rv-ok={view.savedMb > 0} class:rv-warn={view.savedMb < 0}>{formatSize(Math.abs(view.savedMb))}{view.gainPct === null ? "" : ` · ${view.gainPct >= 0 ? "−" : "+"}${frNum(Math.abs(view.gainPct), 0)} %`}</span></div>
        {#if verified.length > 0}
          <div class="rv-set"><span>Vérification</span><span class="rv-val" class:rv-warn={verifiedOk < verified.length}>{verifiedOk} sur {verified.length} conforme{verifiedOk > 1 ? "s" : ""}</span></div>
        {/if}
        {#if videoKept > 0}
          <div class="rv-set" title="Le réencodage n'allégeait pas ces fichiers : leur vidéo est copiée sans perte."><span>Déjà optimisées</span><span class="rv-val">{plural(videoKept, "vidéo d'origine gardée", "vidéos d'origine gardées")}</span></div>
        {/if}
        <div class="rv-set"><span>Vitesse moyenne</span><span class="rv-val">{avgSpeed === null ? "—" : `${frNum(avgSpeed, 1)}×`}</span></div>
        {#if quality}
          <div class="rv-set" title={`${plural(quality.count, "fichier noté", "fichiers notés")} · min ${frNum(quality.min, qDigits)} · max ${frNum(quality.max, qDigits)}`}>
            <span>Qualité</span><span class="rv-val">{quality.metric.toUpperCase()} moyen {frNum(quality.mean, qDigits)}</span></div>
        {/if}
      </div>
      <div class="rv-group" role="group" aria-labelledby="er-g2">
        <span class="rv-group-title" id="er-g2">Et maintenant</span>
        {#if originals}<p class="rv-note">{originals}</p>{/if}
        <!-- Rien à relancer : pas de ligne (un bouton toujours grisé n'apporte rien). -->
        {#if retryable > 0}
          <div class="rv-set"><span>{encoder.files.some((f) => f.status === "error" && isRetryable(f)) ? "Fichiers en échec" : "Fichiers ignorés"}</span>
            <Button size="md" disabled={encoder.encoding} onclick={retryAll} title={retryTitle(retryC)}>
              <RotateCcw class="ico" aria-hidden="true" />{`Réessayer (${retryNoun(retryC)})`}
            </Button></div>
        {/if}
        {#if trashable.length > 0}
          <div class="rv-set"><span>{plural(trashable.length, "original", "originaux")}</span>
            <Button size="md" disabled={trashing || encoder.encoding} onclick={() => void trashOriginals()} title="Demande confirmation, avec la liste des fichiers">
              <Trash2 class="ico" aria-hidden="true" />Mettre à la Corbeille…
            </Button></div>
        {/if}
        <div class="rv-set"><span>Fichiers terminés</span>
          <Button size="md" disabled={doneCount === 0} onclick={clearDone} title="Retire de la file les fichiers terminés. Rien n'est supprimé sur le disque.">
            <ListX class="ico" aria-hidden="true" />Retirer de la file
          </Button></div>
        {#if exportable}
          <div class="rv-set rv-set--wrap"><span>Rapport de vérification</span>
            <span class="rv-export" role="group" aria-label="Exporter le rapport de vérification du lot">
              {#each VERIFY_EXPORT_FORMATS as f}
                <Button size="md" onclick={() => exportReport(f)} disabled={exporting !== null} title={`Exporter en ${VERIFY_EXPORT_MIME_LABEL[f]}`}>
                  {exporting === f ? "…" : VERIFY_EXPORT_MIME_LABEL[f]}
                </Button>
              {/each}
            </span></div>
        {/if}
      </div>
      {#if machineRows.length > 0}
        <div class="rv-group rv-group--machine" role="group" aria-labelledby="er-g3" title="Moyennes relevées pendant le lot, pauses exclues">
          <span class="rv-group-title" id="er-g3">Machine (moyennes du lot)</span>
          {#each machineRows as r (r.id)}
            <div class="rv-set"><span>{r.label}</span><span class="rv-val" class:rv-off={r.unavailable}>{r.value}</span></div>
          {/each}
        </div>
      {/if}
    </div>

    {#if toTreat.length > 0 || leftovers.length > 0}
      <ul class="rv-alerts" aria-label="À traiter">
        {#each toTreat as r (r.path)}
          <li class="rv-alert" class:rv-alert--error={r.kind === "error"} class:rv-alert--warn={r.kind !== "error"} title={`${r.name}\n${r.detail}`}>
            {#if r.kind === "error"}<CircleAlert class="ico-sm" aria-hidden="true" />{:else}<TriangleAlert class="ico-sm" aria-hidden="true" />{/if}
            <b>{shortName(r.path, r.name)} · {r.kind === "error" ? "échec" : "à vérifier"}</b><span class="rv-alert-detail">{r.detail}</span>
            {#if r.kind === "error" && canRetry(r.path)}
              <Button size="sm" variant="ghost" class="rv-show" disabled={encoder.encoding} onclick={() => retryOne(r.path)} title="Relancer ce fichier"><RotateCcw class="ico-sm" aria-hidden="true" />Réessayer</Button>
            {:else if r.hasReport}
              <Button size="sm" variant="ghost" class="rv-show" onclick={() => openReport(r.path)} title="Ouvrir le rapport de vérification dans l'inspecteur"><FileSearch class="ico-sm" aria-hidden="true" />Voir le rapport</Button>
            {/if}
          </li>
        {/each}
        {#each leftovers as l (l.path)}
          <li class="rv-alert rv-alert--warn" title={`${l.name}
${l.partPath}`}>
            <TriangleAlert class="ico-sm" aria-hidden="true" />
            <b>{shortName(l.path, l.name)} · partiel non supprimé</b><span class="rv-alert-detail">{l.partPath}</span>
            <Button size="sm" variant="ghost" class="rv-show" onclick={() => void revealPath(l.partPath)} title="Afficher le fichier partiel dans l'Explorateur"><FolderOpen class="ico-sm" aria-hidden="true" />Afficher</Button>
          </li>
        {/each}
      </ul>
    {/if}

    <span class="rv-common-title">Le lot, fichier par fichier</span>
    <div class="rv-table" role="table" aria-label="Fichiers du lot (↑ ↓ pour parcourir, Entrée pour revenir à la file)" bind:this={tableEl} oncontextmenu={onTableCtx}>
      <div class="rv-row rv-row--head" role="row">
        <span role="columnheader">Fichier</span><span role="columnheader">État</span>
        <span role="columnheader" class="c-r">Durée</span><span role="columnheader" class="c-r">Taille</span><span role="columnheader" class="c-r">Gain</span>
        <span role="columnheader">Destination</span>
      </div>
      {#each view.rows as r (r.path)}
        {@const res = byPath.get(r.path)}
        {@const Icon = KIND_ICON[r.kind]}
        <div class="rv-row" class:rv-row--focus={inspector.focusedPath === r.path} role="row" data-er-row={r.path}>
          <span role="cell" class="c-name">
            <Button variant="bare" class="er-name" data-er-path={r.path} tabindex={tabRow === r.path ? 0 : -1}
              onclick={() => focus(r.path)} ondblclick={() => showInQueue(r.path)} onkeydown={(e) => onRowKey(e, r.path)}
              title={`${r.name}
Clic : montrer dans l'inspecteur · Double-clic ou Entrée : revenir à la file`}>{r.name}</Button>
          </span>
          <span role="cell" class="c-state c-state--{r.kind}"><Icon class="ico-sm" aria-hidden="true" />{KIND_LABEL[r.kind]}</span>
          <span role="cell" class="c-r">{res && res.encode_secs > 0 ? durText(res.encode_secs) : "—"}</span>
          <span role="cell" class="c-r">{res && res.status === "ok" ? `${formatSize(res.original_mb)} → ${formatSize(res.encoded_mb)}` : res && res.original_mb > 0 ? formatSize(res.original_mb) : "—"}</span>
          <span role="cell" class="c-r" title={res?.size_guard?.video_kept ? sizeGuardTooltip(res.size_guard) : undefined}>{res?.status === "ok" && res.size_guard?.video_kept ? "—" : res && isUsable(res) && res.original_mb > 0 ? gainLabel(gainPercent(res.original_mb, res.encoded_mb)) : "—"}</span>
          <span role="cell" class="c-dest">
            {#if res?.status === "ok" && res.output_path}
              {@const out = res.output_path}
              <span class="er-out"><Button variant="bare" class="er-dest" tabindex={-1} onclick={(e: MouseEvent) => onDestClick(e, r.path, out)}
                title={`${dirOf(out)}
${OPEN_FOLDER_HINT}`}>{tailPath(dirOf(out))}</Button>
              <Button variant="ghost" size="sm" class="er-open" tabindex={tabRow === r.path ? 0 : -1} aria-label={`Ouvrir le dossier de « ${r.name} »`}
                title="Afficher le fichier encodé dans l'Explorateur" onclick={() => void revealPath(out)}><FolderOpen class="ico-sm" aria-hidden="true" /></Button></span>
            {:else if r.kind === "cancelled" && encoder.cancelCleanup.has(r.path)}
              {@const c = encoder.cancelCleanup.get(r.path)!}
              <span class="er-note" class:er-note--warn={!c.deleted} title={c.partPath}>{cleanupNote(c)}</span>
            {:else}—{/if}
          </span>
        </div>
      {/each}
    </div>
  </div>
</section>
{/if}

<style>
  /* Même grammaire que la revue avant encodage (StartReview) : bandeau, groupes en carte, points d'attention, tableau. */
  .rv { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); }
  .rv-head {
    flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-6); min-height: 64px; padding: var(--sp-4) var(--sp-7);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .rv-note { margin: 0; font-size: var(--fs-body-lg); line-height: 1.4; color: var(--color-text); }
  .rv-title { margin: 0 var(--sp-6) 0 0; font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .rv-stats { display: flex; flex-wrap: wrap; gap: var(--sp-4) var(--sp-7); margin: 0; }
  .rv-stats div { display: flex; flex-direction: column; gap: 1px; white-space: nowrap; }
  .rv-stats dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rv-stats dd { margin: 0; font-size: var(--fs-sm); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rv-actions { flex: none; display: flex; align-items: center; gap: var(--sp-6); margin-left: auto; }
  .rv-ok { color: var(--color-success) !important; }
  .rv-warn { color: var(--color-warning) !important; }

  .rv-scroll { container-type: inline-size; flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .rv-settings { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: var(--sp-6); padding: var(--sp-6) var(--sp-7) 0; }
  .rv-group {
    display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; padding: var(--sp-5) var(--sp-6) var(--sp-6);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  /* Deux colonnes seulement : le troisième groupe prend toute la ligne sur deux
     colonnes, plutôt que de laisser un trou à droite. */
  @container (min-width: 704px) and (max-width: 1039px) {
    .rv-group--machine { grid-column: 1 / -1; display: grid; grid-template-columns: 1fr 1fr; column-gap: var(--sp-7); }
    .rv-group--machine .rv-group-title { grid-column: 1 / -1; }
  }
  .rv-group-title { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); padding-bottom: var(--sp-2); }
  .rv-set { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); min-height: var(--ctl-h-md); font-size: var(--fs-body-lg); color: var(--color-text); }
  .rv-set--wrap { flex-wrap: wrap; }
  .rv-set > span:first-child { flex: none; white-space: nowrap; }
  .rv-val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .rv-strong { font-weight: 600; }
  .rv-off { color: var(--color-subtext); }
  .rv-export { display: flex; gap: var(--sp-2); }

  .rv-alerts { list-style: none; margin: 0; padding: var(--sp-5) var(--sp-7) 0; display: flex; flex-direction: column; gap: var(--sp-3); }
  .rv-alert {
    display: flex; align-items: center; gap: var(--sp-4); min-height: 36px; padding: 0 var(--sp-3) 0 var(--sp-5);
    border-radius: var(--r-ctl); background: var(--tint-neutral); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .rv-alert--error { background: var(--tint-danger); }
  .rv-alert--warn { background: var(--tint-warning); }
  .rv-alert b { flex: none; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .rv-alert-detail { flex: 1 1 auto; min-width: 0; margin-left: var(--sp-5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rv-alert > :global(svg) { flex: none; width: 18px; height: 18px; color: var(--color-subtext); }
  .rv-alert--error > :global(svg) { color: var(--color-danger); }
  .rv-alert--warn > :global(svg) { color: var(--color-warning); }
  .rv-alert :global(.btn.rv-show) { flex: none; margin-left: auto; font-weight: 400; font-size: var(--fs-xs); color: var(--color-text); }

  .rv-common-title { padding: var(--sp-6) var(--sp-7) var(--sp-3); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .rv-table {
    --rv-cols: minmax(0, 3fr) 140px 90px 150px 96px minmax(0, 2fr);
    display: flex; flex-direction: column; min-width: 600px; margin: 0 var(--sp-7) var(--sp-6);
  }
  /* À côté de l'inspecteur, sur une fenêtre de 1366 px : colonnes resserrées plutôt qu'un défilement horizontal. */
  @container (max-width: 880px) { .rv-table { --rv-cols: minmax(0, 3fr) 120px 72px 128px 56px minmax(0, 2fr); } }
  .rv-row {
    display: grid; grid-template-columns: var(--rv-cols); align-items: center; gap: var(--sp-5); min-height: 40px;
    padding: var(--sp-2) var(--sp-4); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .rv-row:hover:not(.rv-row--head) { background: var(--row-hover); }
  .rv-row.rv-row--focus, .rv-row.rv-row--focus:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .rv-row--head { position: sticky; top: 0; z-index: 1; min-height: var(--head-h); padding-block: 0; background: var(--color-layer-0); font-weight: 400; }
  .c-r { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .c-name { min-width: 0; }
  .c-name :global(.er-name) { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-size: var(--fs-sm); color: var(--color-text); }
  .c-name :global(.er-name:focus-visible) { box-shadow: var(--sh-focus-ring); border-radius: var(--r-ctl); }
  /* Destination : fin du chemin, chemin complet en infobulle (même lecture que « Lot en cours »). */
  .c-dest { min-width: 0; }
  /* Icône de dossier : place toujours réservée (rien ne bouge), visible au survol de la ligne ou au clavier. */
  .er-out { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); min-width: 0; }
  .er-out :global(.er-dest) { min-width: 0; }
  .er-out :global(.btn.er-open) { flex: none; opacity: 0; }
  .rv-row:hover .er-out :global(.btn.er-open), .rv-row:focus-within .er-out :global(.btn.er-open) { opacity: 1; }
  /* Fichier annulé : ce que le nettoyage a fait (texte secondaire, avertissement si le partiel est resté). */
  .er-note { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .er-note--warn { color: var(--color-warning); }
  .c-dest :global(.er-dest) { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-size: var(--fs-xs); color: var(--color-subtext); }
  .c-state { display: inline-flex; align-items: center; gap: var(--sp-2); white-space: nowrap; }
  .c-state--ok :global(svg) { color: var(--color-success); }
  .c-state--warning, .c-state--suspect { color: var(--color-warning); }
  .c-state--error { color: var(--color-danger); }
</style>
