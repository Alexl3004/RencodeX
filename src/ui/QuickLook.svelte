<!--
  QuickLook — aperçu rapide d'un fichier de la file, en popover posé sous le fichier (au-dessus s'il manque de place).
    · Double-clic sur une ligne ou une vignette (FileTable), ou menu clic droit « Aperçu rapide » : ouvre l'aperçu,
      inspecteur ouvert ou replié ; il suit ensuite le fichier focalisé (flèches, clic sur un autre fichier) ;
    · Entrée : ouvre la fiche détaillée (onglet Résumé) ; Échap ou clic ailleurs : ferme.
  Contenu compact : affiche TMDB de l'œuvre si la détection l'a identifiée (sinon image de la vidéo), nom de sortie,
  état du cycle de vie (prêt, en file, en cours, terminé, erreur) et tailles, puis une grille libellé / valeur : œuvre,
  vidéo (codec source → sortie), pistes audio et sous-titres conservées, pistes exclues, préréglage, dossier.
  Lecture seule, mêmes calculs que la vignette de la grille et le Résumé de l'inspecteur. État : quickLook.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { CircleCheck, CircleX, Clock, FolderOpen, ImageOff, Play, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { quickLook } from "#lib/stores/app/quickLook.svelte";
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
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { codecShortLabel } from "#lib/fileTable/rowSignals";
  import { sizeDeltaText } from "#lib/stores/encoding/sizeGuard";
  import { summarizeFailure } from "#lib/stores/encoding/errorExplain";
  import { filePresetCell, presetCodecBadge } from "#lib/stores/encoding/filePreset";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { estimateSizeLabel, formatGain } from "#lib/fileTable/outputEstimate";
  import { excludedSummary, infoBlock, summaryTracks } from "#lib/inspector/inspectorSummary";
  import { outputTrackViews } from "#lib/inspector/outputTrackViews";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { revealPath } from "#lib/revealPath";
  import { formatSize } from "#lib/utils";

  let popEl = $state<HTMLDivElement | null>(null);
  let pos = $state<{ left: number; top: number } | null>(null);

  // L'aperçu n'a de sens que sur l'Accueil, sans vue ni fenêtre par-dessus. La console Logs ne compte pas : elle flotte
  // au-dessus de la file sans la cacher.
  const available = $derived(windows.current === null && !syncView.current && !ficheView.current && !startRecapUi.current);
  const file = $derived(quickLook.path ? (encoder.files.find((f) => f.path === quickLook.path) ?? null) : null);
  const open = $derived(available && file !== null);
  $effect(() => { if (quickLook.open && (!available || !file)) quickLook.close(); });
  // Ouvert, il suit le fichier focalisé (flèches de la file, clic sur un autre fichier) : seul un CHANGEMENT de focus
  // le déplace (à l'ouverture, le focus peut encore être sur un autre fichier).
  $effect(() => {
    const focused = inspector.focusedPath;
    untrack(() => { if (focused && quickLook.open && focused !== quickLook.path) quickLook.show(focused); });
  });

  // ── Contenu ──
  const isRunning = $derived(!!file && file.status === "encoding" && encoder.progress?.file_name !== undefined && encoder.encoding);
  const percent = $derived(isRunning && encoder.progress ? Math.max(0, Math.min(100, encoder.progress.percent)) : null);
  const analysed = $derived(!!file && file.status !== "pending" && file.status !== "analysing");
  // Affiche de l'œuvre si la détection l'a identifiée ; sinon l'image de la vidéo (demandée seulement dans ce cas).
  const hasPoster = $derived(!!file && workTmdbRef([file]) !== null);
  const thumb = $derived(file && !hasPoster ? thumbnails.get(file.path) : undefined);
  $effect(() => {
    const f = file;
    if (f && !hasPoster && analysed && !thumbnails.get(f.path)) thumbnails.request(f.path, thumbAt(f.duration_secs));
  });
  const info = $derived(
    file && analysed
      ? infoBlock({
          remote: file.remote_kind ?? null,
          cleanedTitle: file.cleaned?.title ?? "",
          cleanedYear: file.cleaned?.year ?? "",
          seasonEpisode: file.cleaned?.season_episode ?? "",
          outputName: file.output_name,
          general: [],
        })
      : null,
  );
  const work = $derived(info ? [info.title, info.sub].filter(Boolean).join(" · ") : "");
  const meta = $derived(file ? tileMeta(file, true).info : "");
  const target = $derived(file ? presetCodecBadge(encoder.settingsFor(file.preset_id)) : null);
  const video = $derived.by(() => {
    if (!file || !analysed) return "";
    const src = codecShortLabel(file);
    const codec = target ? (src === target ? `${src} réencodée` : `${src} → ${target}`) : `${src} conservée`;
    return [codec, meta].filter(Boolean).join(" · ");
  });
  const views = $derived(file && analysed && file.streams.length > 0 ? outputTrackViews(file) : []);
  const tracks = $derived(summaryTracks(views));
  const excluded = $derived(excludedSummary(views));
  const preset = $derived(file ? filePresetCell(encoder.filePresetState(file), "", null).text : "");
  const outputPath = $derived(file?.result?.output_path ?? null);
  const folder = $derived(
    outputPath ? outputPath.replace(/[\\/][^\\/]*$/, "") : file ? effectiveOutputDir(file, encoder.outputDir) : "",
  );
  const estimate = $derived(file ? fileEstimates.forFile(file) : null);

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
    if (estimate?.kind === "copy") return { from: formatSize(estimate.sourceMb), to: "", gain: "", note: "quasi inchangée (copie)" };
    if (estimate) return { from: formatSize(estimate.sourceMb), to: estimateSizeLabel(estimate), gain: formatGain(estimate.gainPct) };
    return f.size_mb > 0 ? { from: formatSize(f.size_mb), to: "", gain: "" } : null;
  });

  // ── Position : sous le fichier (au-dessus s'il manque de place), bornée à la fenêtre ──
  const GAP = 6;
  function place() {
    if (!open || !file || !popEl) return;
    const anchor = document.querySelector<HTMLElement>(`.filetable-slot [data-file-path="${CSS.escape(file.path)}"]`);
    const r = anchor?.getBoundingClientRect();
    // Fichier sorti de la zone visible de la file (défilement) : l'aperçu se ferme plutôt que de rester collé au bord
    // de la fenêtre, détaché de son fichier.
    const view = (anchor?.closest("[data-file-scroll]") ?? anchor?.closest(".filetable-slot"))?.getBoundingClientRect();
    if (r && view && (r.bottom <= view.top || r.top >= view.bottom)) { quickLook.close(); return; }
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
    void file?.path; void popEl; void status; void sizes; void tracks;
    if (!open) { pos = null; return; }
    const id = requestAnimationFrame(place);
    return () => cancelAnimationFrame(id);
  });

  // ── Clavier (capture : passe avant la file et les raccourcis) ──
  function onKey(e: KeyboardEvent) {
    if (!open || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (isEditableTarget(e.target) || document.querySelector('[role="menu"], [aria-modal="true"]')) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      quickLook.close();
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopImmediatePropagation();
      openFiche();
    }
  }
  function onPointer(e: PointerEvent) {
    if (!open) return;
    const t = e.target as HTMLElement | null;
    if (popEl?.contains(t) || t?.closest?.(".filetable-slot [data-file-path]")) return;
    quickLook.close();
  }
  function openFiche() {
    if (!file) return;
    const path = file.path;
    quickLook.close();
    ficheView.open(path, "resume");
  }
</script>

<svelte:window onkeydowncapture={onKey} onpointerdowncapture={onPointer} onresize={place} onscrollcapture={place} />

{#if open && file}
  <div class="ql" bind:this={popEl} role="dialog" aria-label="Aperçu rapide : {file.output_name}{file.output_ext}"
    style:left="{pos?.left ?? 0}px" style:top="{pos?.top ?? 0}px" class:ql--hidden={!pos}>
    <div class="ql-head">
      {#if hasPoster}
        <WorkPoster title={info?.title ?? file.output_name} files={[file]} size="lg" />
      {:else}
        <div class="ql-img">
          {#if thumb?.status === "ok"}
            <img class:ql-veiled={spoilerGuard.blur} src={thumb.src} alt="" draggable="false" />
          {:else if thumb?.status === "loading"}
            <Loader size={14} stroke={2} color="var(--color-subtext)" />
          {:else}
            <ImageOff class="ql-ph" aria-hidden="true" />
          {/if}
        </div>
      {/if}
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
        {#if percent !== null}
          <span class="ql-prog" aria-hidden="true"><span class="ql-prog-fill" class:ql-prog-fill--paused={encoder.paused} style:width="{percent}%"></span></span>
        {/if}
      </div>
    </div>
    <dl class="ql-kv">
      {#if work}<div><dt>Œuvre</dt><dd title={work}>{work}</dd></div>{/if}
      {#if video}<div><dt>Vidéo</dt><dd title={video}>{video}</dd></div>{/if}
      {#each tracks as t (t.index)}
        {@const value = [t.lang, t.tech, t.flags].filter(Boolean).join(" · ")}
        <div><dt>{t.kind === "ST" ? "Sous-titres" : t.kind}</dt><dd title={t.techTitle}>{value}</dd></div>
      {/each}
      {#if excluded}<div><dt>Exclues</dt><dd class="ql-dim" title={excluded}>{excluded}</dd></div>{/if}
      {#if preset}<div><dt>Préréglage</dt><dd title={preset}>{preset}</dd></div>{/if}
      {#if folder}<div><dt>Dossier</dt><dd title={folder}>{folder}</dd></div>{/if}
    </dl>
    <div class="ql-foot">
      {#if outputPath}
        <Button size="sm" variant="ghost" title={outputPath} onclick={() => outputPath && void revealPath(outputPath)}>
          <FolderOpen class="ico-sm" aria-hidden="true" />Ouvrir le dossier
        </Button>
      {/if}
      <span class="ql-gap"></span>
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
  .ql-head { display: flex; gap: var(--sp-5); align-items: flex-start; padding: var(--sp-5); }
  .ql-img {
    position: relative; flex: none; width: var(--quicklook-thumb-w); aspect-ratio: 16 / 9;
    display: grid; place-items: center; border-radius: var(--r-ctl); overflow: hidden; background: var(--color-track);
  }
  .ql-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .ql-img img.ql-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .ql-img :global(.ql-ph) { width: var(--sp-6); height: var(--sp-6); color: var(--color-subtext2); }
  .ql-id { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .ql-name { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  .ql-src { font-size: var(--fs-2xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  .ql-state { display: inline-flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .ql-state--ok { color: var(--color-success); }
  .ql-state--warn { color: var(--color-warning); }
  .ql-state--err { color: var(--color-danger); }
  .ql-state--run { color: var(--color-text); }
  .ql-state--muted { color: var(--color-subtext); }
  .ql-sizes { display: flex; align-items: baseline; gap: var(--sp-2); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .ql-from { color: var(--color-subtext); }
  .ql-arrow { color: var(--color-subtext2); }
  .ql-to { font-weight: 600; color: var(--color-text); }
  .ql-note { color: var(--color-subtext); }
  .ql-gain { margin-left: auto; font-weight: 600; color: var(--color-success); }
  .ql-prog { display: block; height: var(--sp-1); margin-top: var(--sp-2); border-radius: var(--sp-1); background: var(--color-track); overflow: hidden; }
  .ql-prog-fill { display: block; height: 100%; background: var(--color-accent-fill); }
  .ql-prog-fill--paused { background: var(--color-warning); }
  .ql-kv { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--sp-5); row-gap: var(--sp-1); margin: 0; padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border2); }
  .ql-kv div { display: contents; }
  .ql-kv dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ql-kv dd { margin: 0; font-size: var(--fs-xs); color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ql-kv dd.ql-dim { color: var(--color-subtext); }
  .ql-foot { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-5); border-top: 1px solid var(--color-border2); background: var(--color-layer-2); }
  .ql-gap { flex: 1 1 auto; }
</style>
