<!--
  QuickLook — aperçu rapide d'un fichier de la file, en popover posé sous le fichier (au-dessus s'il manque de place).
    · Double-clic sur une ligne ou une vignette (FileTable), ou menu clic droit « Aperçu rapide » : ouvre l'aperçu,
      inspecteur ouvert ou replié ; il suit ensuite le fichier focalisé (flèches, clic sur un autre fichier) ;
    · Entrée : ouvre la fiche détaillée (onglet Résumé) ; Échap ou clic ailleurs : ferme.
  Maquette L1-14 : image de la vidéo (16:9), titre de l'œuvre et « S01E22 · 2024 · Animé · TMDB », puis une grille
  Fichier · Vidéo · Audio · Sous-titres · Sortie (« H.265 · ≈ 606 Mo (−55 %) · Équilibré »), et un pied d'aide clavier.
  Gardés en plus de la maquette : pistes exclues, nom de sortie, état, dossier, « Ouvrir le dossier » et la fiche.
  Lecture seule, mêmes calculs que la vignette de la grille et le Résumé de l'inspecteur. État : quickLook.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { CircleCheck, CircleX, Clock, FolderOpen, ImageOff, Play, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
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
  import { thumbAt } from "#lib/fileTable/gridModel";
  import { getStatusLabel } from "#lib/fileTable/statusView";
  import { codecShortLabel, mediaKindBadge } from "#lib/fileTable/rowSignals";
  import { containerLabel, resolutionCell } from "#lib/fileTable/rowModel";
  import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { sizeDeltaText, VIDEO_KEPT_LABEL } from "#lib/stores/encoding/sizeGuard";
  import { fileFailure } from "#lib/stores/encoding/analysisError";
  import { filePresetCell, presetCodecBadge } from "#lib/stores/encoding/filePreset";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { LOW_GAIN_LABEL, estimateSizeLabel, formatGain } from "#lib/fileTable/outputEstimate";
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
  // Image de la vidéo (maquette L1-14), demandée à l'ouverture.
  const thumb = $derived(file ? thumbnails.get(file.path) : undefined);
  $effect(() => {
    const f = file;
    if (f && analysed && !thumbnails.get(f.path)) thumbnails.request(f.path, thumbAt(f.duration_secs));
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
  /** Titre : l'œuvre (TMDB ou nom nettoyé), sinon le nom de sortie. */
  const title = $derived(info?.title || (file ? file.output_name : ""));
  /** « S01E22 · 2024 · Animé · TMDB ». */
  const headSub = $derived(
    file && analysed
      ? [file.cleaned?.season_episode, info?.sub.split(" · ")[0], mediaKindBadge(detectProfileKey(file)).label, file.remote_kind ? "TMDB" : ""]
          .filter((x, i, a) => !!x && a.indexOf(x) === i).join(" · ")
      : "",
  );
  const durText = (secs: number) => {
    const t = Math.round(secs), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min ${s} s`;
  };
  /** Fichier : « 23 min 40 s · 1,35 Go · MKV ». */
  const fileLine = $derived(
    file && analysed
      ? [file.duration_secs > 0 ? durText(file.duration_secs) : "", file.size_mb > 0 ? formatSize(file.size_mb, 0) : "", containerLabel(file)].filter(Boolean).join(" · ")
      : "",
  );
  const target = $derived(file ? presetCodecBadge(encoder.fileSettings(file)) : null);
  /** Vidéo source : « H.264 · 1080p ». */
  const video = $derived.by(() => {
    if (!file || !analysed) return "";
    const res = resolutionCell(file);
    return [codecShortLabel(file), res === "—" ? "" : res].filter(Boolean).join(" · ");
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
    if (f.status === "error") return { tone: "err", text: fileFailure(f)?.short ?? "Erreur" };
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
      return { from: formatSize(f.result.original_mb), to: formatSize(f.result.encoded_mb), gain: g === "—" ? "" : g, note: f.result.size_guard?.video_kept ? VIDEO_KEPT_LABEL.toLowerCase() : undefined };
    }
    if (estimate?.kind === "copy") return { from: formatSize(estimate.sourceMb), to: "", gain: "", note: "quasi inchangée (copie)" };
    if (estimate?.kind === "lowGain") return { from: formatSize(estimate.sourceMb), to: "", gain: "", note: LOW_GAIN_LABEL };
    if (estimate) return { from: formatSize(estimate.sourceMb), to: estimateSizeLabel(estimate), gain: formatGain(estimate.gainPct) };
    return f.size_mb > 0 ? { from: formatSize(f.size_mb), to: "", gain: "" } : null;
  });
  /** Sortie : « H.265 · ≈ 606 Mo (−55 %) · Équilibré » (codec cible, taille obtenue ou estimée, préréglage). */
  const outLine = $derived.by(() => {
    if (!file) return "";
    const codec = target ?? "Copie vidéo";
    const size = sizes?.to ? `${sizes.to}${sizes.gain ? ` (${sizes.gain})` : ""}` : sizes?.note ?? "";
    return [codec, size, preset].filter(Boolean).join(" · ");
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
      <div class="ql-img">
        {#if thumb?.status === "ok"}
          <img class:ql-veiled={spoilerGuard.blur} src={thumb.src} alt="" draggable="false" />
        {:else if thumb?.status === "loading"}
          <Loader size={14} stroke={2} color="var(--color-subtext)" />
        {:else}
          <ImageOff class="ql-ph" aria-hidden="true" />
        {/if}
      </div>
      <div class="ql-id">
        <span class="ql-name" title={title}>{title}</span>
        {#if headSub}<span class="ql-src">{headSub}</span>{/if}
        {#if percent !== null}
          <span class="ql-prog" aria-hidden="true"><span class="ql-prog-fill" class:ql-prog-fill--paused={encoder.paused} style:width="{percent}%"></span></span>
        {/if}
      </div>
    </div>
    <dl class="ql-kv">
      {#if fileLine}<div><dt>Fichier</dt><dd title={fileLine}>{fileLine}</dd></div>{/if}
      {#if video}<div><dt>Vidéo</dt><dd title={video}>{video}</dd></div>{/if}
      {#each tracks as t (t.index)}
        {@const value = [t.lang, t.tech, t.flags].filter(Boolean).join(" · ")}
        <div><dt>{t.kind === "ST" ? "Sous-titres" : t.kind}</dt><dd title={t.techTitle}>{value}</dd></div>
      {/each}
      {#if excluded}<div><dt>Exclues</dt><dd class="ql-dim" title={excluded}>{excluded}</dd></div>{/if}
      {#if outLine}<div><dt>Sortie</dt><dd title={outLine}>{outLine}</dd></div>{/if}
      <!-- Gardés en plus de la maquette : nom de sortie, état, dossier. -->
      <div><dt>Nom</dt><dd title={file.output_name + file.output_ext}>{file.output_name}{file.output_ext}</dd></div>
      {#if status}
        <div><dt>État</dt><dd class="ql-state ql-state--{status.tone}">
          {#if status.tone === "ok"}<CircleCheck class="ico-sm" aria-hidden="true" />
          {:else if status.tone === "err"}<CircleX class="ico-sm" aria-hidden="true" />
          {:else if status.tone === "warn"}<TriangleAlert class="ico-sm" aria-hidden="true" />
          {:else if status.tone === "run"}<Play class="ico-sm" aria-hidden="true" />
          {:else}<Clock class="ico-sm" aria-hidden="true" />{/if}
          {status.text}
        </dd></div>
      {/if}
      {#if folder}<div><dt>Dossier</dt><dd title={folder}>{folder}</dd></div>{/if}
    </dl>
    <div class="ql-foot">
      <span class="ql-keys">Entrée : fiche détaillée · ↑↓ : fichier suivant · Échap : fermer</span>
      <span class="ql-gap"></span>
      {#if outputPath}
        <Button size="sm" variant="ghost" title={outputPath} onclick={() => outputPath && void revealPath(outputPath)}>
          <FolderOpen class="ico-sm" aria-hidden="true" />Ouvrir le dossier
        </Button>
      {/if}
      <Button size="sm" variant="ghost" onclick={openFiche}>Fiche détaillée</Button>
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
  /* Titre de l'œuvre sur deux lignes au plus (maquette L1-14). */
  .ql-name {
    font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.4; color: var(--color-text); user-select: text;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .ql-src { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  .ql-kv dd.ql-state { display: inline-flex; align-items: center; gap: var(--sp-2); }
  .ql-state--ok { color: var(--color-success); }
  .ql-state--warn { color: var(--color-warning); }
  .ql-state--err { color: var(--color-danger); }
  .ql-state--run { color: var(--color-text); }
  .ql-state--muted { color: var(--color-subtext); }
  .ql-prog { display: block; height: var(--sp-1); margin-top: var(--sp-2); border-radius: var(--sp-1); background: var(--color-track); overflow: hidden; }
  .ql-prog-fill { display: block; height: 100%; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .ql-prog-fill--paused { background: var(--color-warning); }
  .ql-kv { display: grid; grid-template-columns: 6rem minmax(0, 1fr); column-gap: var(--sp-5); row-gap: var(--sp-2); margin: 0; padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border2); }
  .ql-kv div { display: contents; }
  .ql-kv dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ql-kv dd { margin: 0; font-size: var(--fs-xs); color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ql-kv dd.ql-dim { color: var(--color-subtext); }
  /* Pied (maquette L1-14) : aide clavier en texte atténué, sur la même couche que le panneau. */
  .ql-foot { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-5); border-top: 1px solid var(--color-border2); }
  .ql-keys { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ql-gap { flex: 1 1 auto; }
</style>
