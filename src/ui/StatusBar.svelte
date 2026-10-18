<!--
  StatusBar — barre d'état du bas (convention Explorateur Windows).
  Gauche : détail du fichier sélectionné (onglet Accueil) sinon agrégats du lot
           + estimation durée/taille de sortie avant lancement.
  Droite : résumé des réglages d'encodage (cliquable → onglet Encodage).
  Placée sous la FileToolbar. Remplace les modes « détail fichier », « prêt » et « vide » de ProgressPanel.
-->
<script lang="ts">
  import { presetIconByKey } from "$lib/stores/encoding/presetIcons";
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
    audioSummary,
    isSelectionActive,
    outputName,
    presetLabel,
    selectActiveFiles,
    videoSummary,
  } from "$lib/stores/encoding/progressView";
  import {
    Box,
    Clock,
    Package,
    Subtitles,
    Video,
    Volume2,
    Zap,
  } from "@lucide/svelte";

  let {
    activeTab = "home",
    onOpenEncoding,
  }: { activeTab?: string; onOpenEncoding?: () => void } = $props();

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

  // ── Réglages ────────────────────────────────────────────────────────────
  // Fichiers prêts qui ont leur propre préréglage (hors réglage global).
  let ownPresetCount = $derived(
    activeFiles.filter((f) => f.status === "ready" && f.preset_id).length,
  );
  let activePresetIcon = $derived(
    presetIconByKey(encoder.allEncodePresets().find((p) => p.id === encoder.activePresetId)?.icon),
  );
  let settings = $derived([
    {
      icon: activePresetIcon?.component ?? Zap,
      label: "Préréglage",
      val:
        (presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom") +
        (ownPresetCount > 0 ? ` · ${ownPresetCount} personnalisé${ownPresetCount > 1 ? "s" : ""}` : ""),
    },
    { icon: Video,     label: "Vidéo",       val: videoSummary(encoder.videoMode, encoder.crf, encoder.preset) },
    { icon: Volume2,   label: "Audio",       val: audioSummary(encoder.audioCodecRules, encoder.audioBitrate) },
    { icon: Box,       label: "Conteneur",   val: (encoder.container ?? "mkv").toUpperCase() },
    { icon: Subtitles, label: "Sous-titres", val: String(encoder.subExtractFormat) },
  ]);
</script>

<footer class="statusbar" aria-label="Barre d'état">
  <!-- ── Gauche ── -->
  <div class="left" use:listAnimate>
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
      <span class="lbl keep empty-msg">Aucun fichier — ajoutez-en pour commencer</span>

    {:else}
      {#if selectionActive}<span class="tag">Sélection</span>{/if}
      <span class="item"><span class="val"><Num value={agg.count} /></span><span class="lbl keep">fichier{agg.count > 1 ? "s" : ""}</span></span>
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

  <!-- ── Droite : réglages ── -->
  <button
    type="button"
    class="settings"
    onclick={() => onOpenEncoding?.()}
    title={`Réglages d'encodage — ouvrir l'onglet Encodage\n${settings.map((x) => `${x.label} : ${x.val}`).join("\n")}`}
    aria-label="Réglages d'encodage : {settings.map((x) => `${x.label} ${x.val}`).join(', ')}. Ouvrir l'onglet Encodage"
  >
    {#each settings as st, i}
      {#if i > 0}<span class="sep" class:opt-set={i >= 3} aria-hidden="true"></span>{/if}
      <span class="setting" class:opt-set={i >= 3} class:setting--keep={i === 0}>
        <st.icon class="ico" aria-hidden="true" />
        <span class="setting-label">{st.label}</span>
        <span class="setting-val">{st.val}</span>
      </span>
    {/each}
  </button>
</footer>

<style>
  .statusbar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    flex-wrap: nowrap;       /* toujours UNE seule ligne */
    column-gap: 14px;
    height: 26px;            /* hauteur fixe */
    box-sizing: border-box;
    overflow: hidden;
    padding: 0 12px;
    background: transparent;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    container-type: inline-size;
  }

  .left {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 12px;
    overflow: hidden;
    white-space: nowrap;
  }
  .left > * { flex-shrink: 0; }
  .left > .filename { flex-shrink: 1; min-width: 0; }
  /* Message « liste vide » : toujours visible, tronqué avec « … » si la place manque */
  .left > .empty-msg { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }

  .item { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .item.dim { opacity: 0.55; }
  .val { font-weight: 700; color: var(--color-text); }
  .val.danger { color: var(--color-danger); }
  .val { transition: color calc(0.2s * var(--motion-scale, 1)); }
  .lbl { color: var(--color-subtext); }
  .tag {
    font-size: var(--fs-xs); font-weight: 700; color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-radius: var(--r-ctl); padding: 1px 8px;
  }
  .filename {
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-text);
    max-width: 38ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .sep { width: 1px; height: 11px; background: var(--color-border); opacity: 0.7; flex-shrink: 0; }
  :global(.statusbar .ico) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.statusbar .muted) { color: var(--color-subtext2); }

  .gain-chip {
    font-size: var(--fs-xs); font-weight: 700; color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 20%, transparent);
    border-radius: var(--r-ctl); padding: 1px 6px;
  }

  .chips { display: inline-flex; align-items: center; flex-wrap: nowrap; gap: 4px; min-width: 0; overflow: hidden; }
  .chip {
    display: inline-flex; align-items: center; gap: 3px;
    font-size: var(--fs-xs); font-weight: 600; border-radius: var(--r-ctl); padding: 1px 7px 1px 5px;
  }
  .chip-v { color: var(--color-accent);  background: color-mix(in srgb, var(--color-accent) 10%, transparent);  border: 1px solid color-mix(in srgb, var(--color-accent) 20%, transparent); }
  .chip-a { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 10%, transparent); border: 1px solid color-mix(in srgb, var(--color-success) 20%, transparent); }
  .chip-s { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 10%, transparent); border: 1px solid color-mix(in srgb, var(--color-warning) 20%, transparent); }

  /* ── Réglages (droite) ─────────────────────────────────── */
  .settings {
    margin-left: auto;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 2px 8px;
    min-width: 0;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    color: inherit;
    font: inherit;
    cursor: pointer;
    transition: background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .settings:hover { background: var(--color-surface); border-color: var(--color-border); }
  .settings:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .setting { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .setting-label { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .setting-val { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }

  /* Réduction progressive : on retire d'abord le moins important */
  @container (max-width: 1000px) { .setting-label { display: none; } }
  @container (max-width: 900px) {
    .left .lbl:not(.keep) { display: none; }   /* « total », « durée », « sortie »… */
    .opt-sub, .item.dim, .chips { display: none; }
  }
  @container (max-width: 760px) { .opt-set { display: none; } }
  /* Très étroit : seul le préréglage actif reste (icône + nom court), puis l'icône seule. */
  @container (max-width: 560px) {
    .setting:not(.setting--keep), .settings .sep { display: none; }
    .setting--keep .setting-val { max-width: 90px; overflow: hidden; text-overflow: ellipsis; }
  }
  @container (max-width: 380px) { .setting--keep .setting-val { display: none; } }
</style>