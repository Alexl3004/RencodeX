<!--
  QuickLook — aperçu rapide du fichier focalisé de la file, quand l'inspecteur est replié (inspectorPanel).
    · Espace sur un fichier de la file, au repos : ouvre / ferme l'aperçu (à la place de cocher le fichier). Pendant un
      encodage, Espace reste la pause du lot ; l'aperçu passe alors par un double-clic → fiche, ou l'inspecteur ;
    · flèches : la file garde ses touches (← → en grille, ↑ ↓ en liste), l'aperçu suit le fichier focalisé ;
    · Entrée : ouvre la fiche détaillée (onglet Résumé), Échap ou clic ailleurs : ferme.
  Contenu selon le cycle de vie : en file (sortie estimée), en cours (progression), terminé (taille obtenue, gain,
  vérification), en erreur (cause). Lecture seule : mêmes calculs que la vignette de la grille (FileTile).
  Popover posé sous le fichier (au-dessus s'il manque de place), borné à la fenêtre. État d'affichage seul.
-->
<script lang="ts">
  import { CircleCheck, CircleX, Clock, FolderOpen, ImageOff, Play, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { thumbnails } from "#lib/stores/app/thumbnails.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { thumbAt, tileMeta } from "#lib/fileTable/gridModel";
  import { getStatusLabel } from "#lib/fileTable/statusView";
  import { sizeDeltaText } from "#lib/stores/encoding/sizeGuard";
  import { summarizeFailure } from "#lib/stores/encoding/errorExplain";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { estimateSizeLabel, formatGain } from "#lib/fileTable/outputEstimate";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { revealPath } from "#lib/revealPath";
  import { formatSize } from "#lib/utils";

  let open = $state(false);
  let popEl = $state<HTMLDivElement | null>(null);
  let pos = $state<{ left: number; top: number } | null>(null);

  const file = $derived(open && inspector.focusedPath ? (encoder.files.find((f) => f.path === inspector.focusedPath) ?? null) : null);
  // L'aperçu n'a de sens que sur l'Accueil, inspecteur replié, sans vue ni fenêtre par-dessus.
  const available = $derived(
    !inspectorPanel.shown && !windows.anyOpen && !syncView.current && !ficheView.current && !startRecapUi.current,
  );
  $effect(() => { if (open && (!available || !file)) open = false; });

  // ── Contenu ──
  const isRunning = $derived(!!file && file.status === "encoding" && encoder.progress?.file_name !== undefined && encoder.encoding);
  const percent = $derived(isRunning && encoder.progress ? Math.max(0, Math.min(100, encoder.progress.percent)) : null);
  const thumb = $derived(file ? thumbnails.get(file.path) : undefined);
  $effect(() => {
    const f = file;
    if (f && f.status !== "pending" && f.status !== "analysing" && !thumbnails.get(f.path)) thumbnails.request(f.path, thumbAt(f.duration_secs));
  });
  const meta = $derived(file ? tileMeta(file).info : "");
  const preset = $derived(file ? filePresetCell(encoder.filePresetState(file), "", null).text : "");
  const estimate = $derived(file ? fileEstimates.forFile(file) : null);
  const outputPath = $derived(file?.result?.output_path ?? null);

  type Line = { tone: "ok" | "warn" | "err" | "muted" | "run"; text: string };
  const status = $derived.by((): Line | null => {
    const f = file;
    if (!f) return null;
    if (percent !== null) return { tone: "run", text: `${encoder.paused ? "En pause" : "Encodage"} · ${Math.floor(percent)} %` };
    if (f.status === "error") return { tone: "err", text: f.error_msg ? summarizeFailure(f.error_msg).short : "Erreur" };
    if (f.status === "done" && f.result) {
      const v = f.result.verify;
      return { tone: v && v.status !== "ok" ? "warn" : "ok", text: v && v.status !== "ok" ? "Terminé · à vérifier" : "Terminé" };
    }
    if (f.status === "queued" || (encoder.encoding && batchRun.paths?.has(f.path) && f.status === "ready")) {
      const eta = batchRun.eta.get(f.path);
      return { tone: "muted", text: eta !== undefined && !encoder.paused ? `En file · vers ${clock(eta)}` : "En file" };
    }
    if (f.status === "analysing" || f.status === "pending") return { tone: "muted", text: "Analyse…" };
    if (f.status === "ready") return { tone: "muted", text: "Prêt" };
    return { tone: "warn", text: getStatusLabel(f.status, false, false) };
  });
  // Tailles : source → obtenue (terminé) ou estimée (prêt), avec le gain.
  const sizes = $derived.by((): { from: string; to: string; gain: string; note?: string } | null => {
    const f = file;
    if (!f) return null;
    if (f.status === "done" && f.result) {
      const g = sizeDeltaText(f.result.original_mb, f.result.encoded_mb);
      return { from: formatSize(f.result.original_mb), to: formatSize(f.result.encoded_mb), gain: g === "—" ? "" : g };
    }
    if (estimate?.kind === "copy") return { from: formatSize(estimate.sourceMb), to: "", gain: "", note: "taille quasi inchangée (copie des flux)" };
    if (estimate) return { from: formatSize(estimate.sourceMb), to: estimateSizeLabel(estimate), gain: formatGain(estimate.gainPct) };
    return f.size_mb > 0 ? { from: formatSize(f.size_mb), to: "", gain: "" } : null;
  });

  // ── Position : sous le fichier focalisé (au-dessus s'il manque de place), bornée à la fenêtre ──
  const GAP = 6;
  function place() {
    if (!open || !file || !popEl) return;
    const anchor = document.querySelector<HTMLElement>(`.filetable-slot [data-file-path="${CSS.escape(file.path)}"]`);
    const r = anchor?.getBoundingClientRect();
    const w = popEl.offsetWidth;
    const h = popEl.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!r) { pos = { left: Math.max(GAP, (vw - w) / 2), top: Math.max(GAP, (vh - h) / 2) }; return; }
    let top = r.bottom + GAP;
    if (top + h > vh - GAP) top = Math.max(GAP, r.top - GAP - h);
    const left = Math.min(Math.max(GAP, r.left), vw - w - GAP);
    pos = { left, top };
  }
  $effect(() => {
    void file?.path; void popEl; void status; void sizes;
    if (!open) { pos = null; return; }
    const id = requestAnimationFrame(place);
    return () => cancelAnimationFrame(id);
  });

  // ── Clavier (capture : passe avant la sélection de la file et la pause d'Espace) ──
  function inFileList(t: EventTarget | null): boolean {
    const el = t as HTMLElement | null;
    if (!el || el === document.body) return true;
    return typeof el.closest === "function" && !!el.closest(".filetable-slot [data-file-path]");
  }
  function onKey(e: KeyboardEvent) {
    if (!available || e.ctrlKey || e.altKey || e.metaKey) return;
    if (isEditableTarget(e.target) || document.querySelector('[role="menu"], [aria-modal="true"]')) return;
    if (e.key === " " && !e.shiftKey) {
      // Pendant un encodage, Espace reste la pause du lot (ShortcutManager) : l'aperçu ne s'ouvre qu'au repos.
      if (!open && (encoder.encoding || !inFileList(e.target) || !inspector.focusedPath)) return;
      if (e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      e.preventDefault();
      e.stopImmediatePropagation();
      open = !open;
      return;
    }
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      open = false;
    } else if (e.key === "Enter" && !e.shiftKey && file) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openFiche();
    }
  }
  function onPointer(e: PointerEvent) {
    if (!open) return;
    const t = e.target as HTMLElement | null;
    if (popEl?.contains(t) || t?.closest?.("[data-file-path]")) return;
    open = false;
  }
  function openFiche() {
    if (!file) return;
    const path = file.path;
    open = false;
    ficheView.open(path, "resume");
  }
</script>

<svelte:window onkeydowncapture={onKey} onpointerdowncapture={onPointer} onresize={place} onscrollcapture={place} />

{#if open && file}
  <div class="ql" bind:this={popEl} role="dialog" aria-label="Aperçu rapide : {file.output_name}{file.output_ext}"
    style:left="{pos?.left ?? 0}px" style:top="{pos?.top ?? 0}px" class:ql--hidden={!pos}>
    <div class="ql-head">
      <div class="ql-img">
        {#if thumb?.status === "ok"}
          <img class:ql-veiled={spoilerGuard.blur} src={thumb.src} alt="" draggable="false" />
        {:else if thumb?.status === "loading"}
          <Loader size={14} stroke={2} color="var(--color-subtext)" />
        {:else}
          <ImageOff class="ql-ph" aria-hidden="true" />
        {/if}
        {#if percent !== null}
          <span class="ql-prog" aria-hidden="true"><span class="ql-prog-fill" class:ql-prog-fill--paused={encoder.paused} style:width="{percent}%"></span></span>
        {/if}
      </div>
      <div class="ql-id">
        <span class="ql-name" title={file.output_name + file.output_ext}>{file.output_name}{file.output_ext}</span>
        <span class="ql-src" title={file.path}>{file.filename}</span>
        {#if status}
          <span class="ql-state ql-state--{status.tone}">
            {#if status.tone === "ok"}<CircleCheck class="ico-sm" aria-hidden="true" />
            {:else if status.tone === "err"}<CircleX class="ico-sm" aria-hidden="true" />
            {:else if status.tone === "warn"}<TriangleAlert class="ico-sm" aria-hidden="true" />
            {:else if status.tone === "run"}<Play class="ico-sm" aria-hidden="true" />
            {:else}<Clock class="ico-sm" aria-hidden="true" />{/if}
            {status.text}
          </span>
        {/if}
        {#if sizes}
          <span class="ql-sizes">
            <span class="ql-from">{sizes.from}</span>
            {#if sizes.to}<span class="ql-arrow" aria-hidden="true">→</span><span class="ql-to">{sizes.to}</span>{/if}
            {#if sizes.gain}<span class="ql-gain">{sizes.gain}</span>{/if}
            {#if sizes.note}<span class="ql-note">{sizes.note}</span>{/if}
          </span>
        {/if}
      </div>
    </div>
    {#if meta || preset}
      <dl class="ql-kv">
        {#if meta}<div><dt>Fichier</dt><dd>{meta}</dd></div>{/if}
        {#if preset}<div><dt>Préréglage</dt><dd>{preset}</dd></div>{/if}
      </dl>
    {/if}
    <div class="ql-foot">
      <span class="ql-hint">Flèches : fichier voisin · <kbd class="kbd">Échap</kbd> fermer</span>
      <span class="ql-gap"></span>
      {#if outputPath}
        <Button size="sm" variant="secondary" title={outputPath} onclick={() => outputPath && void revealPath(outputPath)}>
          <FolderOpen class="ico-sm" aria-hidden="true" />Ouvrir le dossier
        </Button>
      {/if}
      <Button size="sm" variant="secondary" onclick={openFiche}>Ouvrir la fiche <kbd class="kbd">Entrée</kbd></Button>
    </div>
  </div>
{/if}

<style>
  /* Surface flottante (menus, popovers) : couche 3, ombre de popover ; sous les fenêtres d'outils et les modales. */
  .ql {
    position: fixed;
    z-index: var(--z-quicklook);
    width: min(var(--quicklook-w), calc(100vw - var(--sp-7)));
    display: flex;
    flex-direction: column;
    background: var(--color-layer-3);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-card);
    box-shadow: var(--sh-popover);
    overflow: hidden;
  }
  .ql--hidden { visibility: hidden; }
  .ql-head { display: flex; gap: var(--sp-6); align-items: flex-start; padding: var(--sp-6); }
  .ql-img {
    position: relative; flex: none; width: var(--quicklook-thumb-w); aspect-ratio: 16 / 9;
    display: grid; place-items: center; border-radius: var(--r-ctl); overflow: hidden; background: var(--color-track);
  }
  .ql-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .ql-img img.ql-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .ql-img :global(.ql-ph) { width: var(--sp-7); height: var(--sp-7); color: var(--color-subtext2); }
  .ql-prog { position: absolute; left: 0; right: 0; bottom: 0; height: var(--sp-2); background: var(--color-track); }
  .ql-prog-fill { display: block; height: 100%; background: var(--color-accent-fill); }
  .ql-prog-fill--paused { background: var(--color-warning); }
  .ql-id { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .ql-name { font-family: var(--font-display); font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  .ql-src { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  .ql-state { display: inline-flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-1); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .ql-state--ok { color: var(--color-success); }
  .ql-state--warn { color: var(--color-warning); }
  .ql-state--err { color: var(--color-danger); }
  .ql-state--run { color: var(--color-text); }
  .ql-state--muted { color: var(--color-subtext); }
  .ql-sizes { display: flex; align-items: baseline; gap: var(--sp-3); margin-top: var(--sp-3); font-variant-numeric: tabular-nums; }
  .ql-from { font-size: var(--fs-sm); color: var(--color-subtext); }
  .ql-arrow { color: var(--color-subtext2); }
  .ql-to { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-text); }
  .ql-note { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ql-gain { margin-left: auto; font-size: var(--fs-sm); font-weight: 600; color: var(--color-success); }
  .ql-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--sp-6); row-gap: var(--sp-2); margin: 0; padding: var(--sp-5) var(--sp-6); border-top: 1px solid var(--color-border2); }
  .ql-kv div { display: contents; }
  .ql-kv dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ql-kv dd { margin: 0; font-size: var(--fs-xs); color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ql-foot { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-6); border-top: 1px solid var(--color-border2); background: var(--color-layer-2); }
  .ql-hint { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .ql-gap { flex: 1 1 auto; }
</style>
