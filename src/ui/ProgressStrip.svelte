<!--
  ProgressStrip — remplace les modes « encodage », « extraction » et « résumé »
  de l'ancien ProgressPanel. Se loge dans le bandeau du bas (.progress-dock de
  +page.svelte), visible sur tous les onglets. Une seule ligne compacte.
-->
<script lang="ts">
  import { AUTO_ASSIGN_VALUE } from "#lib/stores/app/presetsMenuModel";
  import Num from "#components/Num.svelte";
  import { Button } from "#components/base";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import FilesSummary from "#components/FilesSummary.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { formatTime, formatSize, gainPct } from "#lib/utils";

  /** « −74.2% » si le lot a réduit la taille, « +5.0% » s'il l'a augmentée, « -- » si inconnu. */
  function signedGain(before: number, after: number): string {
    const g = gainPct(before, after);
    if (g === "--") return g;
    return g.startsWith("-") ? `+${g.slice(1)}` : `−${g}`;
  }
  import { donePaths } from "#lib/fileTable/doneFiles";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import VerifySummary from "#components/verify/VerifySummary.svelte";
  import QualitySummary from "#components/verify/QualitySummary.svelte";
  import { summarizeQuality } from "#lib/stores/encoding/qualityMetric";
  import { summarizeVerify, filesWithReport } from "#lib/stores/encoding/verify";
  import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";
  import {
    computeExtractPercent,
    computeTotalPercent,
    estimateBatchGain,
    findByProgressName,
    isSpeedKnown,
    outputName,
    presetLabel,
    selectActiveFiles,
    summarize,
    videoSummary,
    audioSummary,
  } from "#lib/stores/encoding/progressView";
  import {
    AlertTriangle,
    Box,
    ChevronRight,
    CircleCheck,
    Clock,
    ListChecks,
    ListX,
    PanelRightOpen,
    PauseCircle,
    Subtitles,
    Video,
    Volume2,
    XCircle,
    Zap,
  } from "@lucide/svelte";

  let { onOpenEncoding }: { onOpenEncoding?: () => void } = $props();

  type Mode = "encoding" | "extracting" | "summary" | "none";

  let mode = $derived<Mode>(
    encoder.encoding ? "encoding"
    : encoder.extractingSubs ? "extracting"
    : encoder.summary ? "summary"
    : "none",
  );

  let p = $derived(encoder.progress);
  let sp = $derived(encoder.subExtractProgress);
  let s = $derived(encoder.summary);
  let paused = $derived(encoder.paused);
  let extractPaused = $derived(encoder.extractPaused);

  let activeFiles = $derived(
    selectActiveFiles(encoder.files, {
      encodeMode: encoder.encodeSelectionMode,
      encodeSelected: encoder.selectedForEncoding,
      extractMode: encoder.extractSelectionMode,
      extractSelected: encoder.selectedForExtraction,
    }),
  );

  let speedKnown = $derived(isSpeedKnown(p));
  let totalPercent = $derived(computeTotalPercent(p));
  let extractPercent = $derived(computeExtractPercent(sp));
  let batchGain = $derived(estimateBatchGain(activeFiles));
  let errorCount = $derived(activeFiles.filter((f) => f.status === "error").length);

  let currentFile = $derived(p ? findByProgressName(encoder.files, p.file_name) : null);
  let spFile = $derived(sp ? findByProgressName(encoder.files, sp.file_name) : null);
  let nextFile = $derived(activeFiles.find((f) => f.status === "queued") ?? null);
  let nextSubFile = $derived(
    encoder.extractingSubs
      ? (activeFiles.find((f) => f.sub_extract_status === "none") ?? null)
      : null,
  );

  let view = $derived(s ? summarize(s) : null);

  // « Vider les terminés » : visible seulement s'il reste des fichiers terminés dans la liste.
  let doneCount = $derived(donePaths(encoder.files).length);

  // ── Repos : résumé des réglages d'encodage (ex-partie droite de la barre d'état) ──
  let ownPresetCount = $derived(
    activeFiles.filter((f) => f.status === "ready" && f.preset_id).length,
  );
  let readyCount = $derived(activeFiles.filter((f) => f.status === "ready").length);
  let activePresetIcon = $derived(
    presetIconByKey(encoder.allEncodePresets().find((x) => x.id === encoder.activePresetId)?.icon),
  );
  let settings = $derived([
    {
      icon: activePresetIcon?.component ?? Zap,
      label: "Préréglage",
      val:
        // Attribution automatique : le mode remplace « Custom » (aucun preset fixe n'est appliqué à tous les fichiers).
        (encoder.assignMode !== "none"
          ? `Auto · ${AUTO_ASSIGN_VALUE[encoder.assignMode]}`
          : (presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom")) +
        (ownPresetCount > 0 ? ` · ${ownPresetCount} perso` : ""),
    },
    // Attribution automatique : vidéo / audio / conteneur dépendent du preset de CHAQUE fichier, pas d'un réglage global.
    ...(encoder.assignMode !== "none"
      ? []
      : [
          { icon: Video,     label: "Vidéo",       val: videoSummary(encoder.videoMode, encoder.crf, encoder.preset) },
          { icon: Volume2,   label: "Audio",       val: audioSummary(encoder.audioCodecRules, encoder.audioBitrate) },
          { icon: Box,       label: "Conteneur",   val: (encoder.container ?? "mkv").toUpperCase() },
        ]),
    { icon: Subtitles, label: "Sous-titres", val: String(encoder.subExtractFormat) },
  ]);

  // ── Annonce lecteur d'écran : uniquement sur changement d'état (pas à chaque %) ──
  let announce = $derived.by(() => {
    if (mode === "encoding") {
      if (paused) return "Encodage en pause";
      return p ? `Encodage en cours, fichier ${p.file_index + 1} sur ${p.file_total}` : "Encodage en cours";
    }
    if (mode === "extracting") return extractPaused ? "Extraction des sous-titres en pause" : "Extraction des sous-titres en cours";
    if (mode === "summary" && view) {
      return view.wasCancelled
        ? "Encodage annulé"
        : `Encodage terminé, ${view.okCount} sur ${view.total} réussis`;
    }
    return "";
  });

  // ── Popover des échecs ──────────────────────────────────────────────────
  let failOpen = $state(false);
  let failWrap = $state<HTMLElement | null>(null);

  $effect(() => {
    if (mode !== "summary") failOpen = false;
  });

  function onWindowClick(e: MouseEvent) {
    if (failOpen && failWrap && !failWrap.contains(e.target as Node)) failOpen = false;
  }
  function onWindowKey(e: KeyboardEvent) {
    if (e.key === "Escape" && failOpen) {
      failOpen = false;
    }
  }

  function failName(r: { name: string; path: string }): string {
    const f = encoder.files.find((x) => x.filename === r.name || x.path === r.path);
    return f ? outputName(f) : r.name;
  }
</script>

<svelte:window onclick={onWindowClick} onkeydown={onWindowKey} />

{#snippet bar(value: number, label: string, muted: boolean = false)}
  <div
    class="bar"
    class:bar--muted={muted}
    role="progressbar"
    aria-label={label}
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow={Math.round(value)}
  >
    <div class="bar-fill" style="width: {value}%"></div>
  </div>
{/snippet}

<span class="sr-only" aria-live="polite" aria-atomic="true">{announce}</span>

<!-- Conteneur toujours rendu : réserve la place, rien ne bouge entre les états -->
<div class="strip" class:strip--paused={(mode === "encoding" && paused) || (mode === "extracting" && extractPaused)}>

  <!-- ══ ENCODAGE ══ -->
  {#if mode === "encoding"}
    <div class="line">
      {#if paused}
        <PauseCircle class="ico text-warning"  aria-hidden="true" />
      {:else}
        <span class="dot" aria-hidden="true"></span>
      {/if}
      {#if p && p.file_total > 1}
        <span class="counter">{p.file_index + 1}/{p.file_total}</span>
      {/if}
      {#if errorCount > 0}
        <span class="err-badge" title="{errorCount} fichier(s) en erreur dans ce lot">
          <AlertTriangle class="ico-sm" aria-hidden="true" />{errorCount}
        </span>
      {/if}

      {#if p}
        {@const name = currentFile ? outputName(currentFile) : p.file_name}
        {#if currentFile}
          <Button
            variant="ghost"
            size="sm"
            class="h-auto min-w-0 shrink justify-start px-1 py-0.5"
            title={`${name} — afficher les infos dans l'inspecteur`}
            onclick={() => inspector.showFileInfos(currentFile.path)}
          ><span class="filename">{name}</span></Button>
        {:else}
          <span class="filename" title={name}>{name}</span>
        {/if}
        <span class="spacer"></span>
        <span class="lbl">fichier</span>
        {@render bar(p.percent, "Progression du fichier en cours")}
        <span class="pct"><Num value={Math.floor(p.percent)} suffix="%" /></span>
        <span class="sep" aria-hidden="true"></span>
        <span class="meta" title="Temps restant pour ce fichier">
          <Clock class="ico-sm muted" aria-hidden="true" />
          <b>{speedKnown ? formatTime(p.remaining_file) : "—"}</b>
        </span>
      {:else}
        <span class="hint">Initialisation…</span>
      {/if}
      {#if p}
        {#if nextFile}
          <span class="next-chip opt-xwide">
            <Button
              variant="ghost"
              size="sm"
              class="h-auto min-w-0 gap-0.5 p-0"
              title={`Fichier suivant : ${outputName(nextFile)} — afficher les infos dans l'inspecteur`}
              onclick={() => inspector.showFileInfos(nextFile.path)}
            >
              <ChevronRight class="ico-sm" aria-hidden="true" />
              <span class="trunc">{outputName(nextFile)}</span>
            </Button>
          </span>
        {/if}
        <span class="sep" aria-hidden="true"></span>
        <span class="meta" title="Vitesse moyenne">
          <Zap class="ico-sm muted" aria-hidden="true" />
          <b>{#if speedKnown}<Num value={p.speed} decimals={1} suffix="x" />{:else}—{/if}</b>
        </span>
        {#if p.remaining_total > 0}
          <span class="sep" aria-hidden="true"></span>
          <span class="meta" title="Temps restant pour toute la file">
            <span class="lbl">total</span><b>{formatTime(p.remaining_total)}</b>
          </span>
        {/if}
        {#if p.file_total > 1}
          <span class="sep opt-wide" aria-hidden="true"></span>
          <span class="opt-wide batch" title="Progression globale du lot">
            <span class="lbl">lot</span>
            {@render bar(totalPercent, "Progression globale du lot", true)}
            <span class="pct pct--muted"><Num value={totalPercent} suffix="%" /></span>
          </span>
        {/if}
        {#if batchGain}
          <span class="sep opt-wide" aria-hidden="true"></span>
          <span class="gain-chip opt-wide" title="Gain estimé sur l'ensemble du lot">
            <Num value={batchGain.gainPct} decimals={1} suffix="%" />
          </span>
        {/if}
      {/if}
    </div>

  <!-- ══ EXTRACTION SOUS-TITRES ══ -->
  {:else if mode === "extracting"}
    <div class="line">
      {#if extractPaused}
        <PauseCircle class="ico text-warning"  aria-hidden="true" />
      {:else}
        <span class="dot" aria-hidden="true"></span>
      {/if}
      {#if sp && sp.file_total > 1}
        <span class="counter">{sp.file_index + 1}/{sp.file_total}</span>
      {/if}
      {#if sp}
        {@const name = spFile ? outputName(spFile) : sp.file_name}
        <Subtitles class="ico-sm accent" aria-hidden="true" />
        <span class="filename" title={name}>{name}</span>
        <span class="spacer"></span>
        {@render bar(extractPercent, "Progression de l'extraction")}
        <span class="pct"><Num value={extractPercent} suffix="%" /></span>
      {:else}
        <span class="hint">Initialisation…</span>
      {/if}
      {#if nextSubFile}
        <span class="next-chip opt-wide" title="Fichier suivant">
          <ChevronRight class="ico-sm" aria-hidden="true" />
          <span class="trunc">{outputName(nextSubFile)}</span>
        </span>
      {/if}
      <button
        type="button"
        class="details-btn"
        onclick={() => encoder.showExtractionPanel()}
        title="Afficher le panneau d'extraction"
        aria-label="Afficher le panneau d'extraction"
      >
        <PanelRightOpen class="ico-sm" aria-hidden="true" />
        <span class="opt-wide">Détails</span>
      </button>
    </div>

  <!-- ══ RÉSUMÉ ══ -->
  {:else if mode === "summary" && s && view}
    <div class="line">
      {#if view.wasCancelled}
        <XCircle class="ico text-warning"  aria-hidden="true" />
        <span class="state state--warn">Annulé</span>
      {:else}
        <CircleCheck class="ico text-success"  aria-hidden="true" />
        <span class="state state--ok">Terminé</span>
      {/if}
      <span class="meta"><b>{view.okCount}/{view.total}</b><span class="lbl">succès</span></span>
      {#if view.cancelledCount > 0}
        <span class="sep" aria-hidden="true"></span>
        <span class="meta">
          <b class="text-warning" >{view.cancelledCount}</b>
          <span class="lbl">annulé{view.cancelledCount > 1 ? "s" : ""}</span>
        </span>
      {/if}
      {#if view.skippedCount > 0}
        <span class="sep" aria-hidden="true"></span>
        <span class="meta">
          <b>{view.skippedCount}</b>
          <span class="lbl">ignoré{view.skippedCount > 1 ? "s" : ""}</span>
        </span>
      {/if}
      <span class="sep" aria-hidden="true"></span>
      <span class="meta" title="Réduction de taille (source → sortie)">
        <b class="ok">{signedGain(s.total_original_mb, s.total_encoded_mb)}</b>
        <span class="lbl opt-wide">{formatSize(s.total_original_mb)} → {formatSize(s.total_encoded_mb)}</span>
      </span>
      <span class="sep" aria-hidden="true"></span>
      <span class="meta" title="Durée totale">
        <Clock class="ico-sm muted" aria-hidden="true" />
        <b>{formatTime(s.total_secs)}</b>
      </span>
      <span class="sep" aria-hidden="true"></span>
      <button
        type="button"
        class="details-btn recap-btn"
        onclick={() => batchSummaryUi.open()}
        title="Ouvrir la synthèse du lot"
        aria-label="Ouvrir la synthèse du lot"
      >
        <ListChecks class="ico-sm" aria-hidden="true" />
        <span class="opt-wide">Synthèse</span>
      </button>
      {#if summarizeVerify(s.files).total > 0}
        <span class="sep" aria-hidden="true"></span>
        <VerifySummary
          results={s.files}
          onopen={(st) => {
            const first = filesWithReport(encoder.files, st === "ok" ? "all" : st)
              .find((f) => st !== "ok" || f.result?.verify?.status === "ok");
            if (first) inspector.showVerification(first.path);
          }}
        />
      {/if}
      {#if summarizeQuality(s.files)}
        <span class="sep" aria-hidden="true"></span>
        <QualitySummary results={s.files} />
      {/if}
      {#if view.failed.length > 0 || view.allOk}
      <span class="sep" aria-hidden="true"></span>
        {#if view.failed.length > 0}
          <div class="fail-wrap" bind:this={failWrap}>
            <button
              type="button"
              class="fail-btn"
              aria-expanded={failOpen}
              aria-haspopup="true"
              onclick={() => (failOpen = !failOpen)}
            >
              <AlertTriangle class="ico-sm" aria-hidden="true" />
              {view.failed.length} échec{view.failed.length > 1 ? "s" : ""}
            </button>
            {#if failOpen}
              <ul class="fail-pop" aria-label="Fichiers en échec">
                {#each view.failed as r}
                  <li class="fail-item" title={failName(r)}>{failName(r)}</li>
                {/each}
              </ul>
            {/if}
          </div>
        {:else}
          <span class="ok-hint">Tous les fichiers encodés sans erreur</span>
        {/if}
    {/if}
      {#if doneCount > 0}
        <span class="spacer" aria-hidden="true"></span>
        <Button
          size="sm"
          variant="secondary"
          onclick={() => encoder.clearDone()}
          title="Retirer de la liste les fichiers terminés (annulable)"
          aria-label="Vider les terminés : retirer {doneCount} fichier{doneCount > 1 ? 's' : ''} terminé{doneCount > 1 ? 's' : ''} de la liste"
        >
          <ListX class="ico-sm" aria-hidden="true" />
          <span class="opt-wide">Vider les terminés</span>
        </Button>
      {/if}
    </div>

  <!-- ══ REPOS : état + réglages d'encodage ══ -->
  {:else}
    <div class="line line--idle">
      <span class="dot dot--idle" class:dot--ready={readyCount > 0} aria-hidden="true"></span>
      <!-- Résumé de la liste (fichiers, taille, estimations, erreurs) : ex-bandeau au-dessus du tableau. -->
      <FilesSummary />
      <button
        type="button"
        class="settings-btn"
        onclick={() => onOpenEncoding?.()}
        title={`Réglages d'encodage — ouvrir l'onglet Encodage\n${settings.map((x) => `${x.label} : ${x.val}`).join("\n")}`}
        aria-label="Réglages d'encodage : {settings.map((x) => `${x.label} ${x.val}`).join(', ')}. Ouvrir l'onglet Encodage"
      >
        {#each settings as st, i}
          {#if i > 0}<span class="sep" class:opt-set={i >= 3} aria-hidden="true"></span>{/if}
          <span class="setting" class:opt-set={i >= 3} class:setting--keep={i === 0}>
            <st.icon class="ico-sm accent" aria-hidden="true" />
            <span class="setting-label">{st.label}</span>
            <span class="setting-val">{st.val}</span>
          </span>
        {/each}
        <ChevronRight class="settings-chevron" aria-hidden="true" />
      </button>
    </div>
  {/if}
</div>

<style>
  /* Une seule ligne : le strip remplit la hauteur (fixe) du bandeau .progress-dock. */
  .strip {
    flex: 1 1 380px;
    min-width: 0;
    align-self: stretch;
    flex-shrink: 1;
    display: flex;
    align-items: center;
    padding: 0 8px;
    position: relative;
    container-type: inline-size;
  }

  .line {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    min-height: 0;
    line-height: 1.2;
    flex: 1;
  }
  .batch { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }

  .spacer { flex: 1; min-width: 8px; }
  .sep {
    width: 1px;
    height: 12px;
    background: var(--color-border);
    opacity: 0.7;
    flex-shrink: 0;
  }

  .filename {
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex-shrink: 1;
  }
  /* Police de l'interface (plus de monospace pour des libellés) ; chiffres tabulaires : rien ne saute. */
  .counter, .pct, .meta, .lbl, .state, .gain-chip, .next-chip, .err-badge, .fail-btn {
    font-family: inherit;
    font-variant-numeric: tabular-nums;
  }
  .counter { font-size: var(--fs-xs); color: var(--color-subtext); flex-shrink: 0; }
  .state { font-size: var(--fs-md); font-weight: 600; flex-shrink: 0; }
  .state--ok { color: var(--color-success); }
  .state--warn { color: var(--color-warning); }
  .pct {
    font-size: var(--fs-md);
    font-weight: 700;
    color: var(--color-text);
    min-width: 38px;
    text-align: right;
    flex-shrink: 0;
  }
  .pct--muted { color: var(--color-subtext); }
  .meta { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; font-size: var(--fs-xs); white-space: nowrap; }
  .meta b { font-weight: 700; color: var(--color-text); }
  .meta b.ok { color: var(--color-success); }
  /* Fin de lot : la réduction de taille est LE résultat, elle est mise en avant (pastille verte, corps plus grand). */
  .meta b.ok {
    font-size: var(--fs-md);
    padding: 2px 10px;
    border-radius: var(--radius-full);
    background: var(--tint-success);
  }
  .lbl { color: var(--color-subtext); font-size: var(--fs-xs); }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .ok-hint { white-space: nowrap; font-size: var(--fs-xs); color: var(--color-success); opacity: 0.85; }

  :global(.strip .ico) { width: 14px; height: 14px; flex-shrink: 0; }
  :global(.strip .ico-sm) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.strip .muted) { color: var(--color-subtext2); }
  :global(.strip .accent) { color: var(--color-accent); }

  .dot {
    width: 6px; height: 6px; border-radius: 50%;
    background: var(--color-accent); flex-shrink: 0;
  }
  .bar {
    width: clamp(150px, 20vw, 280px);
    height: 10px;
    border-radius: 999px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    overflow: hidden;
    flex-shrink: 0;
  }
  .bar-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--color-accent2), var(--color-accent));
    border-radius: 999px;
    transition: width calc(0.3s * var(--motion-scale, 1)) ease;
  }
  .bar--muted .bar-fill { background: var(--color-subtext); }
  .details-btn {
    display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; margin-left: auto;
    padding: 2px 8px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border); background: var(--color-surface);
    color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 600;
  }
  .recap-btn { margin-left: 0; }
  .details-btn:hover { color: var(--color-text); border-color: var(--color-subtext2); }
  .strip--paused .bar-fill { background: var(--color-warning); }
  .strip--paused .meta b,
  .strip--paused .pct { opacity: 0.6; }

  .gain-chip {
    font-size: var(--fs-sm); font-weight: 700;
    color: var(--color-success);
    background: var(--tint-success);
    border-radius: var(--radius-full); padding: 2px 10px; flex-shrink: 0;
  }
  .next-chip {
    display: inline-flex; align-items: center; gap: 3px;
    font-size: var(--fs-xs);
    color: color-mix(in srgb, var(--color-accent) 80%, var(--color-subtext));
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 15%, transparent);
    border-radius: var(--r-ctl); padding: 1px 7px 1px 5px;
    max-width: 220px; overflow: hidden; flex-shrink: 1; min-width: 0;
  }
  .trunc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .err-badge {
    display: inline-flex; align-items: center; gap: 3px;
    font-size: var(--fs-xs); font-weight: 700; color: var(--color-danger);
    background: var(--tint-danger);
    border-radius: 999px; padding: 2px 8px; flex-shrink: 0;
  }

  /* Échecs : le popover s'ouvre vers le HAUT (la barre est en bas) */
  .fail-wrap { position: relative; }
  .fail-btn {
    display: inline-flex; align-items: center; gap: 4px;
    font-size: var(--fs-xs); font-weight: 700; color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-danger) 20%, transparent);
    border-radius: var(--r-ctl); padding: 1px 8px;
  }
  .fail-btn:hover { background: color-mix(in srgb, var(--color-danger) 14%, transparent); }
  .fail-pop {
    position: absolute; bottom: calc(100% + 8px); left: 0; z-index: 30;
    min-width: 220px; max-width: 420px; max-height: 200px; overflow: auto;
    margin: 0; padding: 4px; list-style: none;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-menu);
  }
  .fail-item {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs); color: var(--color-danger);
    padding: 3px 6px; border-radius: 4px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  /* ── Repos ── */
  .dot--idle { background: var(--color-subtext2); opacity: 0.6; }
  .dot--ready { background: var(--color-success); opacity: 1; }
  /* Résumé des réglages : bouton lisible (texte de l'interface en 12 px, valeurs en couleur de texte) ; ouvre Encodage. */
  .settings-btn {
    display: inline-flex; align-items: center; gap: 10px; min-width: 0; flex-shrink: 1;
    padding: 3px 8px; font: inherit;
    font-family: var(--font-ui), sans-serif; color: var(--color-subtext);
    background: transparent; border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    transition: background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .settings-btn:hover { background: var(--color-surface); border-color: var(--color-border2); }
  .setting { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
  .setting-label { font-size: var(--fs-sm); color: var(--color-subtext); }
  .setting-val { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); }
  .settings-btn :global(.settings-chevron) { width: 12px; height: 12px; flex-shrink: 0; color: var(--color-subtext2); }

  @container (max-width: 1000px) { .setting-label { display: none; } }
  @container (max-width: 900px)  { .opt-set { display: none; } }
  @container (max-width: 640px)  {
    .setting:not(.setting--keep), .settings-btn .sep { display: none; }
    .setting--keep .setting-val { max-width: 90px; overflow: hidden; text-overflow: ellipsis; }
  }

  @container (max-width: 860px) {
    .opt-xwide { display: none; }
  }
  @container (max-width: 700px) {
    .opt-wide { display: none; }
    .bar { width: 100px; }
  }
  @container (max-width: 520px) {
    .bar { width: 70px; }
  }
  @container (max-width: 420px) {
    .filename { display: none; }
    .spacer { display: none; }
  }
</style>