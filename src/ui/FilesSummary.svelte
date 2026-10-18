<!--
  FilesSummary — résumé de la liste, une ligne, au-dessus du tableau (remplace l'ancienne barre d'état).
  Fichier sélectionné (onglet Accueil) : nom, taille, durée, résolution, fps, pistes.
  Sinon : agrégats du lot (fichiers, taille, erreurs) + estimation durée/taille de sortie avant lancement.
-->
<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import Num from "$components/Num.svelte";
  import { listAnimate } from "$lib/actions/listAnimate";
  import { formatTime, formatSize, gainPct } from "$lib/utils";
  import {
    estimateBatch,
    describeBatchEstimate,
    type BatchEstimate,
    type EstimateJobInput,
  } from "$lib/stores/encoding/diskSpace";
  import {
    aggregateFiles,
    isSelectionActive,
    outputName,
    selectActiveFiles,
  } from "$lib/stores/encoding/progressView";
  import {
    Clock,
    Package,
    Subtitles,
    Video,
    Volume2,
  } from "@lucide/svelte";

  let { activeTab = "home" }: { activeTab?: string } = $props();

  // ── Sélection / agrégats ────────────────────────────────────────────────
  let sel = $derived({
    encodeMode: encoder.encodeSelectionMode,
    encodeSelected: encoder.selectedForEncoding,
    extractMode: encoder.extractSelectionMode,
    extractSelected: encoder.selectedForExtraction,
  });
  let activeFiles = $derived(selectActiveFiles(encoder.files, sel));
  let selectionActive = $derived(isSelectionActive(sel));
  let agg = $derived(aggregateFiles(activeFiles));

  // ── Détail du fichier sélectionné ───────────────────────────────────────
  let detailFile = $derived(
    activeTab === "home" && encoder.selectedDetailPath
      ? (encoder.files.find((f) => f.path === encoder.selectedDetailPath) ?? null)
      : null,
  );

  // ── Estimation avant lancement (anti-rebond, ignorée si erreur) ─────────
  let previewJobs = $derived<EstimateJobInput[]>(
    activeFiles
      .filter((f) => f.status === "ready")
      .map((f) => {
        // Réglages effectifs de chaque fichier (préréglage propre ou global)
        const s = encoder.settingsFor(f.preset_id);
        return {
          size_mb: f.size_mb,
          video_mode: s.videoMode,
          crf: s.crf,
          preset: s.preset ?? "p5",
          duration_secs: f.duration_secs,
        };
      }),
  );
  let batchEstimate = $state<BatchEstimate | null>(null);
  let batchView = $derived(batchEstimate ? describeBatchEstimate(batchEstimate) : null);
  let estimateSeq = 0;

  $effect(() => {
    const jobs = previewJobs;
    const busy = encoder.encoding;
    const seq = ++estimateSeq;
    if (busy || jobs.length === 0) {
      batchEstimate = null;
      return;
    }
    const timer = setTimeout(async () => {
      const result = await estimateBatch(jobs);
      if (seq === estimateSeq) batchEstimate = result;
    }, 300);
    return () => clearTimeout(timer);
  });
</script>

<div class="summary-wrap" aria-label="Résumé de la liste" aria-live="polite">
  <div class="summary" use:listAnimate>
    {#if detailFile}
      {@const df = detailFile}
      {@const videoStream = df.streams.find((x) => x.codec_type === "video")}
      {@const audioStreams = df.streams.filter((x) => x.codec_type === "audio")}
      {@const subStreams = df.streams.filter((x) => x.codec_type === "subtitle")}

      <span class="filename" title={outputName(df)}>{outputName(df)}</span>
      <span class="sep" aria-hidden="true"></span>
      <span class="val">{formatSize(df.size_mb)}</span>
      <span class="sep" aria-hidden="true"></span>
      <span class="item"><Clock class="ico muted" aria-hidden="true" /><span class="val">{formatTime(df.duration_secs)}</span></span>
      {#if videoStream?.width}
        <span class="sep" aria-hidden="true"></span>
        <span class="val">{videoStream.width}×{videoStream.height}</span>
      {/if}
      <span class="sep" aria-hidden="true"></span>
      <span class="val">{df.fps.toFixed(3)}fps</span>
      {#if df.result}
        <span class="gain-chip">{gainPct(df.result.original_mb, df.result.encoded_mb)}</span>
      {/if}

      <span class="chips" use:listAnimate>
        {#if videoStream}
          <span class="chip chip-v"><Video class="ico" aria-hidden="true" />{videoStream.codec_name.toUpperCase()}</span>
        {/if}
        {#each audioStreams as a}
          <span class="chip chip-a"><Volume2 class="ico" aria-hidden="true" />{a.codec_name.toUpperCase()}{#if a.language} · {a.language}{/if}</span>
        {/each}
        {#each subStreams as sub}
          <span class="chip chip-s"><Subtitles class="ico" aria-hidden="true" />{#if sub.language}{sub.language.toUpperCase()} · {/if}{sub.codec_name.toUpperCase()}</span>
        {/each}
        {#each df.external_subs ?? [] as _ext}
          <span class="chip chip-s"><Subtitles class="ico" aria-hidden="true" />EXT</span>
        {/each}
      </span>

    {:else if agg.count === 0}
      <span class="lbl keep empty-msg">Ajoutez des fichiers pour commencer</span>

    {:else}
      <!-- Le nombre total de fichiers est déjà dans le titre « Fichiers N » : on ne le répète que pour une sélection. -->
      {#if selectionActive}
        <span class="tag">Sélection</span>
        <span class="item"><span class="val"><Num value={agg.count} /></span><span class="lbl keep">fichier{agg.count > 1 ? "s" : ""}</span></span>
      {/if}
      <span class="item"><span class="val">{formatSize(agg.totalMb)}</span><span class="lbl">total</span></span>

      {#if batchView}
        {#if batchView.timeLabel}
          <span class="item" title={batchView.timeTitle}>
            <Clock class="ico muted" aria-hidden="true" />
            <span class="val">{batchView.timeLabel}</span><span class="lbl">durée</span>
          </span>
        {:else}
          <span class="item dim" title={batchView.timeTitle}>
            <Clock class="ico muted" aria-hidden="true" />
            <span class="lbl">durée : historique insuffisant</span>
          </span>
        {/if}
        {#if batchView.sizeLabel}
          <span class="item" title={batchView.sizeTitle}>
            <Package class="ico muted" aria-hidden="true" />
            <span class="val">{batchView.sizeLabel}</span><span class="lbl">sortie</span>
          </span>
        {/if}
      {/if}

      {#if agg.subCount > 0}
        <span class="item opt-sub"><span class="val"><Num value={agg.subCount} /></span><span class="lbl">pistes sub</span></span>
      {/if}
      {#if agg.errorCount > 0}
        <span class="item">
          <span class="val danger"><Num value={agg.errorCount} /></span>
          <span class="lbl">erreur{agg.errorCount > 1 ? "s" : ""}</span>
        </span>
      {/if}
    {/if}
  </div>
</div>

<style>
  .summary-wrap { flex: 1 1 0; min-width: 0; container-type: inline-size; }
  .summary {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 12px;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .summary > * { flex-shrink: 0; }
  .summary > .filename { flex-shrink: 1; min-width: 0; }
  .summary > .empty-msg { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }

  .item { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .item.dim { opacity: 0.55; }
  .val { font-weight: 600; color: var(--color-text); }
  .val.danger { color: var(--color-danger); }
  .lbl { color: var(--color-subtext); }
  .tag {
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-text);
    background: var(--color-muted); border-radius: var(--r-ctl); padding: 1px 8px;
  }
  .filename {
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-text);
    max-width: 38ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .sep { width: 1px; height: 11px; background: var(--color-border); opacity: 0.7; flex-shrink: 0; }
  :global(.summary .ico) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.summary .muted) { color: var(--color-subtext2); }

  .gain-chip {
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-success);
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); padding: 1px 6px;
  }

  .chips { display: inline-flex; align-items: center; flex-wrap: nowrap; gap: 4px; min-width: 0; overflow: hidden; }
  .chip {
    display: inline-flex; align-items: center; gap: 3px;
    font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
    background: var(--color-field); border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl); padding: 1px 7px 1px 5px;
  }

  /* Réduction progressive : on retire d'abord le moins important */
  @container (max-width: 700px) {
    .summary .lbl:not(.keep) { display: none; }
    .opt-sub, .item.dim, .chips { display: none; }
  }
</style>
