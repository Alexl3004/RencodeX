<!--
  EndReview — synthèse de fin de lot, affichée À LA PLACE de la file. Même cadre que la revue avant encodage et le lot en
  cours (LotHead, LotSide, lot.css) :
    · tête : « Lot terminé » (ou interrompu / annulé), fichiers encodés, économie, durée, heure de fin ; « Retour à la file »
      (Échap), « Ouvrir le dossier », et « Relancer les N fichiers annulés » s'il y en a ; un onglet par résultat ;
    · « À traiter » : un point par échec ou avertissement, avec son action (Réessayer / Voir le rapport), les partiels non
      supprimés et les fichiers annulés ;
    · un panneau par œuvre (lotGroups), avec la destination réelle de chaque sortie (Ctrl+clic : l'Explorateur sur le fichier,
      comme dans « Lot en cours ») ; un clic sur une ligne montre le fichier dans l'inspecteur, ↑ ↓ Début Fin les
      parcourent, Entrée ou double-clic reviennent à la file sur le fichier ; clic droit / Maj+F10 : menu du fichier (celui
      de la file) ; icône de dossier en bout de ligne, au survol et au clavier ;
    · à droite, « Bilan » : espace économisé, résultat (vérification, qualité, vitesse), et maintenant (réessayer, originaux
      à la Corbeille, retirer, exporter le rapport), moyennes de la machine pendant le lot, pauses exclues.
  Ouverte par le store d'encodage en fin de lot (réglage « Synthèse de fin ») ou par « Voir le bilan » dans la barre du bas
  (`batchSummaryUi`). Ne calcule rien de métier : mêmes modèles que l'ancienne synthèse (buildBatchSummary, export…).
-->
<script lang="ts">
  import { ArrowLeft, CircleAlert, FileSearch, FolderOpen, Info, RotateCcw, Trash2, TriangleAlert } from "@lucide/svelte";
  import { isUsable } from "#lib/stores/encoding/resultVerdict";
  import { sizeGuardTooltip, VIDEO_KEPT_LABEL } from "#lib/stores/encoding/sizeGuard";
  import { gainLabel, gainPercent } from "#lib/stores/encoding/sampleEncode";
  import { Button } from "#components/base";
  import RowThumb from "#components/fileTable/RowThumb.svelte";
  import LotHead from "./LotHead.svelte";
  import LotSide from "./LotSide.svelte";
  import LotWorkHead from "./LotWorkHead.svelte";
  import "./lot.css";
  import { lotGroups, type LotGroup } from "#lib/review/lotGroups";
  import { workKeys } from "#lib/fileTable/queueViewsModel";
  import { episodeTitleOf } from "#lib/fileTable/rowModel";
  import type { WorkSizes } from "#lib/fileTable/queueHead";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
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
  import { buildBatchSummary, type BatchRow, type BatchRowKind } from "#lib/stores/encoding/batchSummary";
  import { summarizeQuality } from "#lib/stores/encoding/qualityMetric";
  import { hasAnyReport, VERIFY_EXPORT_FORMATS, VERIFY_EXPORT_MIME_LABEL, type VerifyExportFormat } from "#lib/stores/encoding/verifyExport";
  import { saveVerifyExport } from "#lib/stores/encoding/verifyExportSave";
  import { outputName } from "#lib/stores/encoding/progressView";
  import { dirOf, durText, fileLabel, outputFolder } from "#lib/encoding/renderModel";
  import { tailPath } from "#lib/review/reviewView";
  import { clock } from "#lib/encoding/batchTimeline";
  import { isOpenClick, OPEN_FOLDER_HINT, revealPath } from "#lib/revealPath";
  import { shortcutsStore } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { formatSize, frNum } from "#lib/utils";
  import { cleanupNote } from "#lib/encoding/cancelCleanup";
  import { machineSummaryRows } from "#lib/encoding/machineView";
  import type { AppFile, FileResult } from "#lib/stores/types";

  const KIND_TONE: Record<BatchRowKind, string> = {
    ok: "ok", optimized: "ok", warning: "warn", suspect: "warn", error: "err", skipped: "muted", cancelled: "muted",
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
  const pctText = (pct: number) => `${pct >= 0 ? "−" : "+"}${frNum(Math.abs(pct), 0)} %`;
  const headDetail = $derived.by(() => {
    if (!view) return "";
    const n = view.okCount + view.optimizedCount + view.warningCount + view.suspectCount;
    return [
      `${plural(n, "fichier encodé", "fichiers encodés")} sur ${view.total}`,
      n > 0 ? `${formatSize(Math.abs(view.savedMb))} ${view.savedMb < 0 ? "perdus" : "économisés"}` : "",
      view.totalSecs > 0 ? durText(view.totalSecs) : "",
      batchRun.endedAt !== null ? `${view.cancelledCount > 0 ? "arrêté" : "terminé"} à ${clock(batchRun.endedAt)}` : "",
    ].filter(Boolean).join(" · ");
  });

  // ── Onglets et panneaux d'œuvre ──
  let tab = $state("all");
  /** Œuvres repliées (clé du groupe). */
  let closed = $state<Set<string>>(new Set());
  const TAB_KINDS: readonly { id: string; label: string; kinds: readonly BatchRowKind[] }[] = [
    { id: "bad", label: "À traiter", kinds: ["error", "suspect", "warning"] },
    { id: "done", label: "Terminés", kinds: ["ok", "optimized"] },
    { id: "skipped", label: "Ignorés", kinds: ["skipped"] },
    { id: "cancelled", label: "Annulés", kinds: ["cancelled"] },
  ];
  const tabs = $derived([
    { id: "all", label: "Tous", count: view?.total ?? 0 },
    ...TAB_KINDS.map((t) => ({ id: t.id, label: t.label, count: (view?.rows ?? []).filter((r) => t.kinds.includes(r.kind)).length })).filter((t) => t.count > 0),
  ]);
  /** Fichiers du lot, gardés même une fois retirés de la file : leur nom, leur image et leur œuvre restent affichés. */
  const known = new Map<string, AppFile>();
  const fileOf = $derived.by(() => { for (const f of encoder.files) known.set(f.path, f); return new Map(known); });
  /** Lignes de l'onglet, dans l'ordre du lot (les problèmes ont leur panneau au-dessus). */
  const groups = $derived.by(() => {
    const at = new Map((summary?.files ?? []).map((r, i) => [r.path, i] as const));
    const kinds = TAB_KINDS.find((t) => t.id === tab)?.kinds;
    const list = (view?.rows ?? []).filter((r) => !kinds || kinds.includes(r.kind)).sort((a, b) => (at.get(a.path) ?? 0) - (at.get(b.path) ?? 0));
    const workKeyOf = workKeys([...fileOf.values()]);
    return lotGroups(list, (r) => { const f = fileOf.get(r.path); return (f && workKeyOf(f)) ?? r.path; }, false);
  });
  const isClosed = (g: LotGroup<BatchRow>) => g.rows.length > 1 && closed.has(g.key);
  /** Lignes affichées, dans l'ordre : le clavier les parcourt. */
  const shownRows = $derived(groups.flatMap((g) => (isClosed(g) ? [] : g.rows)));
  function toggleClosed(key: string) {
    const next = new Set(closed);
    next.has(key) ? next.delete(key) : next.add(key);
    closed = next;
  }
  const okResults = (g: LotGroup<BatchRow>) => g.rows.flatMap((r) => { const x = byPath.get(r.path); return x && x.status === "ok" ? [x] : []; });
  const groupTitle = (g: LotGroup<BatchRow>) => { const f = fileOf.get(g.rows[0].path); return f ? fileLabel(f).work : g.rows[0].name; };
  function groupSizes(g: LotGroup<BatchRow>): WorkSizes | null {
    const done = okResults(g);
    const before = done.reduce((n, r) => n + r.original_mb, 0), after = done.reduce((n, r) => n + r.encoded_mb, 0);
    return before > 0 ? { before, after, approx: false, secs: 0, gain: pctText((1 - after / before) * 100) } : null;
  }
  /** Nom d'une ligne : l'épisode et son titre dans le panneau d'une œuvre, l'œuvre pour un fichier seul. */
  function rowName(r: BatchRow, solo: boolean): { head: string; rest: string } {
    const f = fileOf.get(r.path);
    if (!f) return { head: r.name, rest: "" };
    const l = fileLabel(f), title = episodeTitleOf(f.filename, f.cleaned);
    return solo || !l.episode ? { head: l.work, rest: [l.episode, title].filter(Boolean).join(" · ") } : { head: l.episode, rest: title };
  }
  /** Ce qu'il faut savoir du fichier, sous son nom. */
  function rowNote(r: BatchRow): { text: string; warn?: boolean; title?: string } {
    const c = r.kind === "cancelled" ? encoder.cancelCleanup.get(r.path) : undefined;
    if (c) return { text: cleanupNote(c), warn: !c.deleted, title: c.partPath };
    if (r.detail) return { text: r.detail };
    if (byPath.get(r.path)?.verify?.status === "ok") return { text: "Conforme" };
    return { text: r.name };
  }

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
  /** Le fichier dans l'inspecteur, à la place du bilan. */
  function focus(path: string) {
    inspector.setFocusedPath(path);
    inspectorPanel.lotTab = "file";
  }
  function showFile(path: string) {
    focus(path);
    inspectorPanel.reveal();
  }
  /** Clic ailleurs que sur les boutons de la ligne (délégation : le nom et l'icône sont les commandes au clavier). */
  const rowClicks = (el: HTMLElement) => {
    const pathAt = (e: MouseEvent) => {
      const t = e.target as Element;
      return t.closest("button, a") ? undefined : t.closest<HTMLElement>("[data-er-row]")?.dataset.erRow;
    };
    const onClick = (e: MouseEvent) => { const path = pathAt(e); if (path) showFile(path); };
    const onDouble = (e: MouseEvent) => { const path = pathAt(e); if (path) showInQueue(path); };
    el.addEventListener("click", onClick);
    el.addEventListener("dblclick", onDouble);
    return () => { el.removeEventListener("click", onClick); el.removeEventListener("dblclick", onDouble); };
  };
  /** Destination : Ctrl+clic ouvre l'Explorateur sur le fichier encodé ; un clic simple montre le fichier dans l'inspecteur. */
  function onDestClick(e: MouseEvent, path: string, output: string) {
    if (isOpenClick(e)) { void revealPath(output); return; }
    showFile(path);
  }
  /** Clic droit / Maj+F10 : le menu du fichier, comme dans la file. Fichier retiré de la file : pas de menu à lui. */
  function onTableCtx(e: MouseEvent) {
    const path = (e.target as Element | null)?.closest<HTMLElement>("[data-er-row]")?.dataset.erRow;
    if (!path || !encoder.files.some((f) => f.path === path)) return;
    e.preventDefault();
    inspector.setFocusedPath(path);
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
    shownRows.find((r) => r.path === inspector.focusedPath)?.path ?? shownRows[0]?.path ?? null,
  );
  function onRowKey(e: KeyboardEvent, path: string) {
    if (!view || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = shownRows;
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

{#snippet headActions()}
  <Button size="md" onclick={close} title="Revenir à la file (Échap)"><ArrowLeft class="ico" aria-hidden="true" />Retour à la file</Button>
  <Button size="md" variant={cancelledPaths.length > 0 ? "default" : "primary"} disabled={!folder} onclick={() => folder && void revealPath(folder.dir)}
    title={folder ? `${folder.dir}${folder.multiple ? " (plusieurs dossiers)" : ""}` : "Aucun fichier produit"}>
    <FolderOpen class="ico" aria-hidden="true" />Ouvrir le dossier
  </Button>
  {#if cancelledPaths.length > 0}
    <Button size="md" variant="primary" disabled={encoder.encoding} onclick={relaunchCancelled} title="Reprendre le lot avec les fichiers annulés">
      <RotateCcw class="ico" aria-hidden="true" />{cancelledPaths.length > 1 ? `Relancer les ${cancelledPaths.length} fichiers` : "Relancer le fichier"}
    </Button>
  {/if}
{/snippet}

{#snippet fileRow(r: BatchRow, solo: boolean, last: boolean)}
  {@const res = byPath.get(r.path)}
  {@const file = fileOf.get(r.path)}
  {@const name = rowName(r, solo)}
  {@const note = rowNote(r)}
  {@const gain = res && isUsable(res) && res.original_mb > 0 && !res.size_guard?.video_kept ? gainPercent(res.original_mb, res.encoded_mb) : null}
  <div class="lot-row er-row lot-panel" class:lot-panel--first={solo} class:lot-panel--last={last} class:lot-row--focus={inspector.focusedPath === r.path} role="row" data-er-row={r.path}>
    <span class="lot-thumb" role="cell">{#if file}<RowThumb {file} kind="capture" />{/if}</span>
    <span role="cell" class="lot-name">
      <Button variant="bare" class="er-name" data-er-path={r.path} tabindex={tabRow === r.path ? 0 : -1}
        onclick={() => showFile(r.path)} ondblclick={() => showInQueue(r.path)} onkeydown={(e) => onRowKey(e, r.path)}
        title={`${r.name}\nClic : montrer dans l'inspecteur · Double-clic ou Entrée : revenir à la file`}><b>{name.head}</b>{name.rest ? ` ${solo ? "· " : ""}${name.rest}` : ""}</Button>
      <span class="lot-sub cut" class:warn={note.warn} title={note.title ?? note.text}>{note.text}</span>
    </span>
    <span role="cell" class="lot-state lot-state--{KIND_TONE[r.kind]}"><span class="cut">{KIND_LABEL[r.kind]}</span></span>
    <span role="cell" class="c-dur dim"><span class="sr-only">Durée d'encodage </span>{res && res.encode_secs > 0 ? durText(res.encode_secs) : "—"}</span>
    <span role="cell" class="cut" class:dim={res?.status !== "ok"}>{res && res.status === "ok" ? `${formatSize(res.original_mb)} → ${formatSize(res.encoded_mb)}` : res && res.original_mb > 0 ? formatSize(res.original_mb) : "—"}</span>
    <span role="cell" class="cut" class:ok={gain !== null && gain < 0} class:warn={gain !== null && gain > 0} class:dim={gain === null} title={res?.size_guard?.video_kept ? sizeGuardTooltip(res.size_guard) : undefined}>{gain === null ? "—" : gainLabel(gain)}</span>
    {#if res?.status === "ok" && res.output_path}
      {@const out = res.output_path}
      <span role="cell" class="c-dest"><Button variant="bare" class="er-dest" tabindex={-1} onclick={(e: MouseEvent) => onDestClick(e, r.path, out)}
        title={`${dirOf(out)}\n${OPEN_FOLDER_HINT}`}>{tailPath(dirOf(out))}</Button></span>
      <span role="cell"><Button variant="ghost" size="sm" class="er-open" tabindex={tabRow === r.path ? 0 : -1} aria-label={`Ouvrir le dossier de « ${r.name} »`}
        title="Afficher le fichier encodé dans l'Explorateur" onclick={() => void revealPath(out)}><FolderOpen class="ico-sm" aria-hidden="true" /></Button></span>
    {:else}
      <span role="cell" class="c-dest dim">—</span><span role="cell"></span>
    {/if}
  </div>
{/snippet}

{#if summary && view}
<section class="lot er" aria-label="Synthèse du lot">
  <LotHead {title} detail={headDetail} {tabs} bind:active={tab} actions={headActions} />

  <div class="lot-body">
    {#if (toTreat.length > 0 || leftovers.length > 0 || view.cancelledCount > 0) && (tab === "all" || tab === "bad")}
      <section class="lot-points lot-panel lot-panel--first lot-panel--last" aria-labelledby="er-points">
        <h3 id="er-points">{toTreat.length > 0 || leftovers.length > 0 ? "À traiter" : "À savoir"}</h3>
        <ul>
          {#each toTreat as r (r.path)}
            {@const f = fileOf.get(r.path)}
            {@const l = f ? fileLabel(f) : null}
            <li class="lot-point" class:lot-point--error={r.kind === "error"} class:lot-point--warn={r.kind !== "error"} title={`${r.name}\n${r.detail}`}>
              {#if r.kind === "error"}<CircleAlert class="ico" aria-hidden="true" />{:else}<TriangleAlert class="ico" aria-hidden="true" />{/if}
              <span class="lot-point-text"><b>{l ? [l.work, l.episode].filter(Boolean).join(" ") : r.name} {r.kind === "error" ? "a échoué" : "est à vérifier"}</b><span>{r.detail}</span></span>
              {#if r.kind === "error" && canRetry(r.path)}
                <Button size="sm" disabled={encoder.encoding} onclick={() => retryOne(r.path)} title="Relancer ce fichier"><RotateCcw class="ico-sm" aria-hidden="true" />Réessayer</Button>
              {:else if r.hasReport}
                <Button size="sm" onclick={() => openReport(r.path)} title="Ouvrir le rapport de vérification dans l'inspecteur"><FileSearch class="ico-sm" aria-hidden="true" />Voir le rapport</Button>
              {/if}
            </li>
          {/each}
          {#each leftovers as l (l.path)}
            <li class="lot-point lot-point--warn" title={`${l.name}\n${l.partPath}`}>
              <TriangleAlert class="ico" aria-hidden="true" />
              <span class="lot-point-text"><b>{shortName(l.path, l.name)} · partiel non supprimé</b><span>{l.partPath}</span></span>
              <Button size="sm" onclick={() => void revealPath(l.partPath)} title="Afficher le fichier partiel dans l'Explorateur"><FolderOpen class="ico-sm" aria-hidden="true" />Afficher</Button>
            </li>
          {/each}
          {#if view.cancelledCount > 0}
            <li class="lot-point lot-point--full">
              <Info class="ico" aria-hidden="true" />
              <span class="lot-point-text"><b>{plural(view.cancelledCount, "fichier annulé", "fichiers annulés")}</b><span>{originals}</span></span>
              {#if view.cancelledCount < view.total}<Button size="sm" variant="ghost" onclick={() => (tab = "cancelled")}>Montrer</Button>{/if}
            </li>
          {/if}
        </ul>
      </section>
    {/if}

    <div class="lot-list" role="table" aria-label="Fichiers du lot (↑ ↓ pour parcourir, Entrée pour revenir à la file)" bind:this={tableEl} oncontextmenu={onTableCtx} {@attach rowClicks}>
      {#each groups as g (g.key)}
        {@const solo = g.rows.length === 1}
        <div class="lot-gap" role="rowgroup">
          {#if !solo}
            <LotWorkHead title={groupTitle(g)} meta={`${okResults(g).length} sur ${plural(g.rows.length, "encodé")}`} files={g.rows.flatMap((r) => fileOf.get(r.path) ?? [])}
              sizes={groupSizes(g)} closed={isClosed(g)} ontoggle={() => toggleClosed(g.key)} />
          {/if}
          {#if !isClosed(g)}
            {#each g.rows as r, i (r.path)}{@render fileRow(r, solo, i === g.rows.length - 1)}{/each}
          {/if}
        </div>
      {/each}
    </div>
  </div>

  <LotSide label="Bilan">
    <section class="ls-sec" aria-label="Espace économisé">
      <p class="ls-big"><b class:ok={view.savedMb > 0} class:warn={view.savedMb < 0}>{formatSize(Math.abs(view.savedMb))}</b> {view.savedMb < 0 ? "perdus" : "économisés"}{view.gainPct === null ? "" : `, soit ${pctText(view.gainPct)}`}</p>
      {#if summary.total_original_mb > 0}
        <div class="ls-bar"><span style:width="{Math.min(100, (summary.total_encoded_mb / summary.total_original_mb) * 100)}%"></span></div>
        <p class="ls-hint">{formatSize(summary.total_original_mb)} → {formatSize(summary.total_encoded_mb)}</p>
      {/if}
    </section>
    <section class="ls-sec">
      <h3>Résultat</h3>
      {#if verified.length > 0}
        <div class="ls-row"><span>Vérification</span><b class:warn={verifiedOk < verified.length}>{verifiedOk} sur {verified.length} conforme{verifiedOk > 1 ? "s" : ""}</b></div>
      {/if}
      {#if videoKept > 0}
        <div class="ls-row" title="Le réencodage n'allégeait pas ces fichiers : leur vidéo est copiée sans perte."><span>Déjà optimisées</span><b>{plural(videoKept, "vidéo gardée", "vidéos gardées")}</b></div>
      {/if}
      {#if quality}
        <div class="ls-row" title={`${plural(quality.count, "fichier noté", "fichiers notés")} · min ${frNum(quality.min, qDigits)} · max ${frNum(quality.max, qDigits)}`}>
          <span>Qualité</span><b>{quality.metric.toUpperCase()} moyen {frNum(quality.mean, qDigits)}</b></div>
      {/if}
      <div class="ls-row"><span>Vitesse moyenne</span><b>{avgSpeed === null ? "—" : `${frNum(avgSpeed, 1)}×`}</b></div>
      <div class="ls-row"><span>Durée</span><b>{view.totalSecs > 0 ? durText(view.totalSecs) : "—"}</b></div>
    </section>
    <section class="ls-sec">
      <h3>Et maintenant</h3>
      <!-- Rien à relancer : pas de ligne (un bouton toujours grisé n'apporte rien). -->
      {#if retryable > 0}
        <div class="ls-set"><span>{encoder.files.some((f) => f.status === "error" && isRetryable(f)) ? "Fichiers en échec" : "Fichiers ignorés"}</span>
          <Button size="md" disabled={encoder.encoding} onclick={retryAll} title={retryTitle(retryC)}>
            <RotateCcw class="ico" aria-hidden="true" />{`Réessayer (${retryNoun(retryC)})`}
          </Button></div>
      {/if}
      {#if trashable.length > 0}
        <div class="ls-set"><span>{plural(trashable.length, "original vérifié", "originaux vérifiés")}</span>
          <Button size="md" disabled={trashing || encoder.encoding} onclick={() => void trashOriginals()} title="Mettre à la Corbeille : demande confirmation, avec la liste des fichiers">
            <Trash2 class="ico" aria-hidden="true" />Corbeille…
          </Button></div>
      {/if}
      <div class="ls-set"><span>Fichiers terminés</span>
        <Button size="md" disabled={doneCount === 0} onclick={clearDone} title="Retire de la file les fichiers terminés. Rien n'est supprimé sur le disque.">Retirer de la file</Button></div>
      {#if exportable}
        <div class="ls-set er-report"><span>Rapport de vérification</span>
          <span class="er-export" role="group" aria-label="Exporter le rapport de vérification du lot">
            {#each VERIFY_EXPORT_FORMATS as f}
              <Button size="md" onclick={() => exportReport(f)} disabled={exporting !== null} title={`Exporter en ${VERIFY_EXPORT_MIME_LABEL[f]}`}>
                {exporting === f ? "…" : VERIFY_EXPORT_MIME_LABEL[f]}
              </Button>
            {/each}
          </span></div>
      {/if}
    </section>
    {#if machineRows.length > 0}
      <section class="ls-sec" title="Moyennes relevées pendant le lot, pauses exclues">
        <h3>Machine, en moyenne</h3>
        {#each machineRows as r (r.id)}
          <div class="ls-row"><span>{r.label}</span><span class:dim={r.unavailable}>{r.value}</span></div>
        {/each}
      </section>
    {/if}
  </LotSide>
</section>
{/if}

<style>
  /* Cadre, panneaux, points d'attention et panneau de droite : lot.css. */
  .er-row { grid-template-columns: 68px minmax(0, 1fr) 112px 72px 142px 56px minmax(0, 150px) 24px; font-size: var(--fs-xs); }
  .er-row :global(.er-name) { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-size: var(--fs-body); font-weight: 400; color: var(--color-text); }
  .er-row :global(.er-name:focus-visible) { box-shadow: var(--sh-focus-ring); border-radius: var(--r-ctl); }
  /* Destination : fin du chemin, chemin complet en infobulle (même lecture que « Lot en cours »). */
  .c-dest { min-width: 0; }
  .c-dest :global(.er-dest) { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  /* Icône de dossier : place toujours réservée (rien ne bouge), visible au survol de la ligne ou au clavier. */
  .er-row :global(.btn.er-open) { width: var(--ctl-h-sm); min-width: 0; padding: 0; opacity: 0; }
  .er-row:hover :global(.btn.er-open), .er-row:focus-within :global(.btn.er-open) { opacity: 1; }
  .er-report { flex-wrap: wrap; gap: var(--sp-2) var(--sp-5); padding-block: var(--sp-2); }
  .er-export { display: flex; gap: var(--sp-2); }

  @container lot (width < 800px) {
    .er-row { grid-template-columns: 68px minmax(0, 1fr) 104px 136px 52px 24px; }
    .c-dur, .c-dest { display: none; }
  }
  @container lot (width < 640px) { .er-row { grid-template-columns: 68px minmax(0, 1fr) 84px 128px 44px 24px; column-gap: var(--sp-4); } }
</style>
