<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import type { AppFile } from "$lib/stores/types";
  import { formatDuration } from "$lib/stores/naming";
  import { formatSize, formatTime } from "$lib/utils";
  import { effectiveLangs, activeLangs } from "$lib/fileTable/langs";
  import { isExtractEligible } from "$lib/fileTable/selection";
  import {
    getStatusLabel,
    getStatusTone,
    getCopyWarning,
    getSubExtractStatus,
  } from "$lib/fileTable/statusView";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { summarizeFailure } from "$lib/stores/encoding/errorExplain";
  import { filePresetCell } from "$lib/stores/encoding/filePreset";
  import StatusPill from "./StatusPill.svelte";
  import VerifyBadge from "$components/verify/VerifyBadge.svelte";
  import { verifyReportUi } from "$lib/stores/encoding/verifyReportUi.svelte";
  import QualityBadge from "$components/verify/QualityBadge.svelte";
  import { sizeDeltaText, sizeGuardTooltip } from "$lib/stores/encoding/sizeGuard";
  import InlineRename from "./InlineRename.svelte";
  import { withShortcut } from "$lib/stores/prefs/shortcuts.store.svelte";
  import { fileEditParts, fileEditTitle } from "$lib/stores/encoding/fileEdits";
  import { AlertTriangle, CircleCheck, SlidersHorizontal, FolderOpen, RotateCcw, ChevronRight } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { isRetryable } from "$lib/stores/encoding/encoding.store.svelte";
  import { isStateSelectable } from "$lib/fileTable/selection";
  import { presetIconByKey } from "$lib/stores/encoding/presetIcons";
  import { dotPulse } from "ldrs";
  dotPulse.register();

  type Props = {
    file: AppFile;
    /** Fichier actuellement encodé (calculé une fois par le parent, pas par ligne). */
    isCurrentEncoding: boolean;
    /** Prêt mais déjà dans la file (après le fichier en cours). */
    isPending: boolean;
    isFocused: boolean;
    isDragOver: boolean;
    isBeingDragged: boolean;
    /** Aucun tri de colonne actif → le réordonnancement est possible. */
    reorderable: boolean;
    /** Renommage inline en cours sur cette ligne. */
    editing: boolean;
    /** Panneau de pistes déplié sous cette ligne. */
    expanded: boolean;
    ontoggleexpand: (file: AppFile) => void;
    showSize: boolean;
    showAudio: boolean;
    showSubs: boolean;
    showTime: boolean;
    showPreset: boolean;
    onrowclick: (e: MouseEvent, file: AppFile) => void;
    onrowdblclick: (e: MouseEvent, file: AppFile) => void;
    onrowcontextmenu: (e: MouseEvent, file: AppFile) => void;
    onarmdrag: (e: PointerEvent, path: string) => void;
    onstartrename: (file: AppFile) => void;
    oncommitrename: (value: string) => void;
    oncancelrename: () => void;
  };
  let {
    file, isCurrentEncoding, isPending, isFocused, isDragOver, isBeingDragged,
    reorderable, editing, expanded, ontoggleexpand, showSize, showAudio, showSubs, showTime, showPreset,
    onrowclick, onrowdblclick, onrowcontextmenu, onarmdrag,
    onstartrename, oncommitrename, oncancelrename,
  }: Props = $props();

  // ── État dérivé (lu depuis le store : seule cette ligne se réévalue) ────────
  // Réglages effectifs : préréglage propre au fichier, sinon réglages globaux.
  // Modifications manuelles (pistes, langues, sous-titres externes, chapitres) → point discret près du nom.
  let editParts = $derived(
    fileEditParts(file, {
      langSelection: encoder.fileSelAudio.has(file.path) || encoder.fileSelSubs.has(file.path),
      trackEdits: encoder.trackEdits[file.path],
      streamOverrides:
        Object.keys(encoder.audioOverrides[file.path] ?? {}).length +
        Object.keys(encoder.subOverrides[file.path] ?? {}).length,
    }),
  );
  let copyWarn = $derived(getCopyWarning(file, encoder.settingsFor(file.preset_id).videoMode, appearance.codecAlert));
  let presetCell = $derived(
    filePresetCell(
      encoder.filePresetState(file),
      presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom",
      encoder.allEncodePresets().find((p) => p.id === encoder.activePresetId)?.icon ?? null,
    ),
  );
  let presetIcon = $derived(presetIconByKey(presetCell.icon));
  let subStatus = $derived(getSubExtractStatus(file));
  /** Durée compacte pour colonne étroite : « 4m12 », « 1h05 », « 42s » (la version complète est dans l'infobulle). */
  function shortDuration(secs: number): string {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    if (h > 0) return `${h}h${String(m).padStart(2, "0")}`;
    if (m > 0) return `${m}m${String(s).padStart(2, "0")}`;
    return `${s}s`;
  }
  // ── Actions au survol (fin du nom) ──────────────────────────────────────────
  let canReveal = $derived(file.status === "done" && !!file.result?.path);
  let canRetry = $derived(isRetryable(file));
  let showRowActions = $derived(!editing && (canReveal || canRetry));
  async function revealOutput(e: MouseEvent) {
    e.stopPropagation();
    const out = file.result?.path;
    if (!out) return;
    try { await invoke("reveal_in_explorer", { path: out }); }
    catch (err) { console.error("reveal_in_explorer", err); }
  }
  function retryThis(e: MouseEvent) {
    e.stopPropagation();
    if (encoder.encoding) return;
    encoder.retryFailed([file.path]);
  }

  let durSecs = $derived(file.result?.duration_secs ?? file.duration_secs ?? 0);

  let isEncodeEligible = $derived(file.status === "ready");
  // Fichier non prêt (échec, annulé, ignoré, terminé) : cochable pour les actions groupées du menu
  // (Réessayer, Relancer, Ouvrir la destination), sans entrer dans « Encoder (N) ».
  let isStateEligible = $derived(isStateSelectable(file));
  let isStateChecked = $derived(encoder.selectedForState.has(file.path));
  let isSelectable = $derived(isEncodeEligible || isStateEligible);
  let isEncodeSelected = $derived(encoder.selectedForEncoding.has(file.path) || isStateChecked);
  let isExtractSelected = $derived(encoder.selectedForExtraction.has(file.path));
  let inExtractMode = $derived(encoder.extractSelectionMode);
  // En mode sélection unifié les deux modes sont actifs en même temps
  let inSelMode = $derived(encoder.encodeSelectionMode || inExtractMode);
  let isSelected = $derived(isEncodeSelected || isExtractSelected);

  // Sans tri actif, hors mode sélection, ready/queued uniquement (jamais celui en cours).
  let canDrag = $derived(
    reorderable && !inSelMode && (file.status === "ready" || file.status === "queued"),
  );

  let statusLabel = $derived(getStatusLabel(file.status, encoder.paused, isPending));
  let statusTone = $derived(getStatusTone(file.status, encoder.paused, isPending));
  // Échec d'encodage : cause FFmpeg résumée directement dans la ligne.
  let failure = $derived(
    file.status === "error" && file.error_msg !== undefined
      ? summarizeFailure(file.error_msg)
      : null,
  );

  let audioLangs = $derived(
    effectiveLangs(file, "audio", encoder.audioOverrides, encoder.subOverrides),
  );
  let audioSel = $derived(encoder.fileSelAudio.get(file.path) ?? encoder.selAudio);
  let hasAudioOverride = $derived(encoder.fileSelAudio.has(file.path));
  // Langues réellement dans la sortie (cases cochées à la main comprises) : les autres sont grisées.
  let audioActive = $derived(
    activeLangs(file, "audio", audioSel, encoder.audioOverrides[file.path], encoder.trackEdits[file.path]),
  );

  let subLangs = $derived(
    effectiveLangs(file, "subtitle", encoder.audioOverrides, encoder.subOverrides),
  );
  let subSel = $derived(encoder.fileSelSubs.get(file.path) ?? encoder.selSubs);
  let hasSubOverride = $derived(encoder.fileSelSubs.has(file.path));
  let subActive = $derived(
    activeLangs(file, "subtitle", subSel, encoder.subOverrides[file.path], encoder.trackEdits[file.path]),
  );

  let rowTitle = $derived(
    inSelMode
      ? isSelectable
        ? isEncodeSelected ? "Désélectionner" : "Sélectionner"
        : "Fichier non prêt"
      : isSelectable ? "Ctrl+Clic pour sélectionner" : "",
  );
</script>

<tr
  class="group transition-colors
    {isCurrentEncoding ? 'row-encoding' : ''}
    {isSelected ? 'row-selected' : ''}
    {inSelMode && isSelectable ? 'row-sel-mode' : ''}
    {!inSelMode ? 'row-clickable' : ''}
    {inSelMode && !isSelectable ? 'row-sel-disabled' : ''}
    {file.status === 'done' && (file.result?.encode_secs ?? 0) > 0 ? 'row-done' : ''}
    {copyWarn?.tint ? 'row-copy-warn' : ''}
    {isFocused ? 'row-focused' : ''}
    {expanded ? 'row-expanded' : ''}
    {canDrag ? 'row-draggable' : ''}
    {isDragOver ? 'row-drag-over' : ''}
    {isBeingDragged ? 'row-being-dragged' : ''}"
  tabindex="0"
  data-file-path={file.path}
  onpointerdown={(e) => { if (canDrag) onarmdrag(e, file.path); }}
  oncontextmenu={(e) => onrowcontextmenu(e, file)}
  onclick={(e) => onrowclick(e, file)}
  ondblclick={(e) => onrowdblclick(e, file)}
  title={rowTitle}
>
  <!-- Nom de sortie -->
  <td
    class="td-name"
    ondblclick={(e) => {
      // Isolé du dblclick de la ligne (qui ouvre le panneau d'info) :
      // double-clic sur le nom = renommage inline, pas l'aperçu.
      e.stopPropagation();
      if ((e.target as HTMLElement).closest("button")) return;
      onstartrename(file);
    }}
  >
    <div class="td-name-inner">
      <!-- Chevron : déplie le panneau de pistes sous la ligne (sans lancer le glisser-déposer). -->
      {#if file.streams.length > 0}
        <button
          type="button"
          class="chevron {expanded ? 'chevron--open' : ''}"
          aria-expanded={expanded}
          aria-label={expanded ? "Replier les pistes" : "Déplier les pistes"}
          title={withShortcut(expanded ? "Replier les pistes" : "Pistes du fichier", "file-expand")}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={(e) => { e.stopPropagation(); ontoggleexpand(file); }}
          ondblclick={(e) => e.stopPropagation()}
        >
          <ChevronRight class="w-3.5 h-3.5" />
        </button>
      {:else}
        <span class="chevron-spacer" aria-hidden="true"></span>
      {/if}
      {#if editing}
        <InlineRename
          initialValue={file.output_name}
          oncommit={oncommitrename}
          oncancel={oncancelrename}
        />
      {:else}
        <span
          class="truncate font-mono block"
          style="color: var(--color-text);"
          title={file.output_name + file.output_ext}
        >
          {#if inSelMode && isEncodeSelected}
            <span class="sel-dot encode-dot" aria-hidden="true"></span>
          {:else if inSelMode && isExtractSelected}
            <span class="sel-dot extract-dot" aria-hidden="true"></span>
          {/if}
          {file.output_name}{file.output_ext}
          {#if editParts.length > 0}
            <span class="override-dot" role="img" aria-label={fileEditTitle(editParts)} title={fileEditTitle(editParts)}></span>
          {/if}
        </span>
        <!-- Rapport de vérification : à droite du nom (1 seule ligne, ne gonfle pas la colonne Statut). -->
        {#if file.status === "done" && file.result?.verify}
          <span class="name-verify">
            <VerifyBadge report={file.result.verify} compact onopen={() => verifyReportUi.open(file.path)} />
          </span>
        {/if}
        <!-- Actions rapides, visibles au survol de la ligne (ou au focus clavier). -->
        {#if showRowActions}
          <span class="row-actions">
            {#if canReveal}
              <button type="button" class="row-act" title="Afficher dans l'explorateur" aria-label="Afficher le fichier encodé dans l'explorateur"
                onpointerdown={(e) => e.stopPropagation()} ondblclick={(e) => e.stopPropagation()} onclick={revealOutput}>
                <FolderOpen class="w-3 h-3" aria-hidden="true" />
              </button>
            {/if}
            {#if canRetry}
              <button type="button" class="row-act" disabled={encoder.encoding}
                title={encoder.encoding ? "Indisponible pendant un encodage" : "Réessayer ce fichier"} aria-label="Réessayer ce fichier"
                onpointerdown={(e) => e.stopPropagation()} ondblclick={(e) => e.stopPropagation()} onclick={retryThis}>
                <RotateCcw class="w-3 h-3" aria-hidden="true" />
              </button>
            {/if}
          </span>
        {/if}
      {/if}
    </div>
  </td>

  {#if showSize}
    <td class="num">
      {file.size_mb > 0 ? formatSize(file.size_mb) : "—"}
    </td>
  {/if}

  <!-- Audio -->
  {#if showAudio}
    <td class="text-center font-mono" style="color: var(--color-subtext);">
      {#if file.status === "analysing"}
        <l-dot-pulse size="24" speed="1.2" color="var(--color-accent)"></l-dot-pulse>
      {:else}
        <span class="cell-lang-grid" title={hasAudioOverride ? "Pistes personnalisées" : ""}>
          {#each audioLangs as lang}
            <span class="cell-lang-tag {audioActive.has(lang) ? 'cell-lang-tag--on' : 'cell-lang-tag--off'}">{lang.toUpperCase()}</span>
          {/each}
          {#if audioLangs.length === 0}<span>—</span>{/if}
          {#if hasAudioOverride}<span class="cell-override-dot" title="Override actif">●</span>{/if}
        </span>
      {/if}
    </td>
  {/if}

  <!-- Sous-titres -->
  {#if showSubs}
    <td class="text-center font-mono" style="color: var(--color-subtext);">
      <span class="cell-lang-grid" title={hasSubOverride ? "Pistes personnalisées" : ""}>
        {#each subLangs as lang}
          <span class="cell-lang-tag {subActive.has(lang) ? 'cell-lang-tag--sub' : 'cell-lang-tag--off'}">{lang.toUpperCase()}</span>
        {/each}
        {#if subLangs.length === 0}<span>—</span>{/if}
        {#if hasSubOverride}<span class="cell-override-dot" title="Override actif">●</span>{/if}
      </span>
    </td>
  {/if}

  {#if showTime}
    <td class="num">
      {#if durSecs > 0}
        {Math.floor(durSecs / 60)}m{Math.floor(durSecs % 60)}s
      {:else}—{/if}
    </td>
  {/if}

  <!-- Préréglage d'encodage (propre au fichier, sinon préréglage global) -->
  {#if showPreset}
    <td class="text-center">
      <!-- Conteneur de requête : sous ~72 px, une pastille avec icône se réduit à l'icône (nom complet au survol). -->
      <div class="preset-cell">
      <span
        class="preset-pill"
        class:preset-pill--own={presetCell.own}
        class:preset-pill--missing={presetCell.missing}
        class:preset-pill--icon={presetIcon !== null}
        title={`${presetCell.text} — ${presetCell.title}`}
      >
        {#if presetIcon}
          {@const PIcon = presetIcon.component}
          <PIcon class="w-3 h-3 shrink-0" aria-hidden="true" />
        {:else if presetCell.own}<SlidersHorizontal class="w-2.5 h-2.5 shrink-0" aria-hidden="true" />{/if}
        {#if presetCell.missing}<span aria-hidden="true">⚠</span>{/if}
        <span class="preset-pill-text">{presetCell.text}</span>
        {#if presetCell.own}<span class="sr-only">(préréglage propre à ce fichier)</span>{/if}
      </span>
      </div>
    </td>
  {/if}

  <!-- Statut -->
  <td class="text-center td-status">
    {#if isCurrentEncoding && encoder.progress}
      {@const pg = encoder.progress!}
      <div class="status-cell"><div class="status-stack">
        <StatusPill tone="accent" spinner="line">
          <span class="sr-only">{statusLabel} </span>{Math.round(pg.percent)}%
          {#if pg.speed > 0 && pg.remaining_file > 0}
            <span class="status-eta" title={`Temps restant : ${formatTime(pg.remaining_file)}`}><span aria-hidden="true">·</span> {shortDuration(pg.remaining_file)}</span>
          {/if}
        </StatusPill>
        <div class="prog-bar-wrap">
          <div class="prog-bar-fill" style="width: {encoder.progress.percent}%"></div>
        </div>
      </div></div>
    {:else if file.status === "analysing"}
      <StatusPill tone="accent" spinner="line" spinnerSpeed={1.4}>{statusLabel}</StatusPill>
    {:else if file.sub_extract_status === "paused"}
      <StatusPill tone="warn">Extraction en pause</StatusPill>
    {:else if file.sub_extract_status === "extracting"}
      <StatusPill tone="accent" spinner="ring" spinnerSpeed={0.9}>Extraction…</StatusPill>
    {:else if file.status === "done" && file.result}
      {@const gain = sizeDeltaText(file.result.original_mb, file.result.encoded_mb)}
      <div class="status-cell">
      <span
        class="status-inline"
        title={file.result.encode_secs > 0 ? `${statusLabel} — temps d'encodage : ${formatDuration(file.result.encode_secs)}` : statusLabel}
      >
        <!-- Une seule pastille « ✓ -75.8% » ; « Terminé » reste dans l'infobulle et pour les lecteurs d'écran. -->
        <StatusPill tone="success">
          <CircleCheck class="status-check w-2.5 h-2.5 shrink-0" aria-hidden="true" />
          {#if gain === "—"}{statusLabel}{:else}<span class="sr-only">{statusLabel} </span>{gain}{/if}
          {#if file.result.encode_secs > 0}
            <span class="status-time"><span aria-hidden="true">·</span> <span class="sr-only">temps d'encodage </span><span class="time-full">{formatDuration(file.result.encode_secs)}</span><span class="time-short" aria-hidden="true">{shortDuration(file.result.encode_secs)}</span></span>
          {/if}
        </StatusPill>
        <QualityBadge metric={file.result.quality_metric} score={file.result.quality_score} />
        {#if file.result.size_guard}
          <span class="size-guard-badge" title={sizeGuardTooltip(file.result.size_guard)}>plus lourd</span>
        {/if}
        {#if file.video_copy}
          <span
            class="copy-done-badge"
            title="Flux vidéo copié tel quel (remux) : pas de réencodage, donc un gain proche de 0 % est normal."
          >copie</span>
        {/if}
      </span>
      </div>
    {:else}
      <StatusPill tone={statusTone}>{statusLabel}</StatusPill>
    {/if}

    {#if failure}
      <div class="fail-summary" title={failure.detail}>
        <AlertTriangle class="w-2.5 h-2.5 shrink-0" />
        <span class="fail-text">{failure.short}</span>
      </div>
    {/if}

    {#if file.status === "skipped" && file.skip_reason}
      <div
        class="fail-summary fail-summary--note"
        title={file.skip_reason.startsWith("Sortie plus lourde")
          ? "Le réencodage n'a pas réduit la taille : la sortie a été supprimée et la source n'a pas été touchée. Changez la qualité (CRF) puis cliquez sur « Réessayer », ou désactivez le garde-fou dans Encodage › Vérification."
          : "Le fichier de sortie existe déjà : il n'est pas écrasé. Supprimez-le puis cliquez sur « Réessayer », ou choisissez Écraser / Numéroter dans Encodage › Conteneur."}
      >
        <span class="fail-text">{file.skip_reason}</span>
      </div>
    {/if}

    {#if copyWarn}
      <div class="flex flex-col items-center gap-0.5 mt-0.5 max-w-full min-w-0">
        <span class="copy-warn-badge" title={copyWarn.title}>
          <AlertTriangle class="w-2.5 h-2.5 shrink-0" />
          <span class="copy-warn-label">{copyWarn.label}</span>
        </span>
      </div>
    {/if}

    {#if subStatus.label}
      <div class="flex flex-col items-center gap-0.5 mt-0.5">
        <span
          class="font-mono text-[length:var(--fs-2xs)] {subStatus.color} inline-flex items-center gap-0.5"
        >
          {#if file.sub_extract_status === "done"}
            <CircleCheck class="w-2.5 h-2.5" />
          {:else if file.sub_extract_status === "error"}
            <AlertTriangle class="w-2.5 h-2.5" />
          {/if}
          {subStatus.label}
        </span>
      </div>
    {/if}
  </td>
</tr>

<style>
  /* ── Entrée des lignes ── */
  @keyframes row-in {
    from { opacity: 0; transform: translateY(-3px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  :global(tbody) tr {
    animation: row-in calc(0.16s * var(--motion-scale, 1)) ease-out both;
    height: var(--row-h, 44px);
    max-height: var(--row-h, 44px);
    /* Empêche la sélection de texte au Shift+clic / double-clic */
    user-select: none;
  }
  :global(tbody) td {
    overflow: hidden;
    white-space: nowrap;
    padding-top: 3px;
    padding-bottom: 3px;
    border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent);
    transition: background calc(0.12s * var(--motion-scale, 1));
  }
  :global(tbody) tr:last-child td { border-bottom-color: transparent; }

  /* ── Réordonnancement (pointer events, pas de drag&drop natif) ──
     Aucune icône : toute la ligne est saisissable après DRAG_THRESHOLD px. */
  tr.row-draggable {
    touch-action: none; /* évite le scroll tactile pendant le pointerdown/move */
  }
  tr.row-drag-over {
    outline: 2px dashed var(--color-accent);
    outline-offset: -2px;
  }
  tr.row-being-dragged {
    opacity: 0.5;
  }

  /* ── Colonne nom ── */
  .td-name {
    max-width: 0;
    overflow: hidden;
    position: relative;
  }
  .td-name-inner {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-width: 0; /* indispensable pour que le span "truncate" enfant puisse rétrécir dans le flex */
  }
  .td-name-inner > span.truncate {
    flex: 1 1 auto;
    min-width: 0;
  }
  .name-verify { flex: 0 0 auto; display: inline-flex; }
  /* Chevron de dépliage du panneau de pistes. */
  .chevron, .chevron-spacer { flex: 0 0 auto; width: 18px; height: 18px; }
  .chevron {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 0; border: none; border-radius: var(--radius-xs);
    background: transparent; color: var(--color-subtext2); cursor: pointer;
    transition: transform calc(0.12s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .chevron:hover { color: var(--color-text); background: var(--color-panel2); }
  .chevron--open { transform: rotate(90deg); color: var(--color-accent); }
  /* Actions rapides : n'occupent de place qu'au survol / focus de la ligne. */
  .row-actions { display: none; flex: 0 0 auto; align-items: center; gap: 2px; margin-left: 2px; }
  :global(tbody) tr:hover .row-actions,
  :global(tbody) tr:focus-within .row-actions { display: inline-flex; }
  .row-act {
    display: inline-flex; align-items: center; justify-content: center;
    width: 20px; height: 20px; padding: 0; cursor: pointer;
    border: 1px solid transparent; border-radius: var(--radius-sm, 6px);
    background: transparent; color: var(--color-subtext);
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .row-act:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent) 14%, transparent); color: var(--color-accent); }
  .row-act:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .row-act:disabled { opacity: 0.4; cursor: not-allowed; }
  .override-dot {
    display: inline-block;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--color-accent);
    margin-left: 4px;
    vertical-align: middle;
    flex-shrink: 0;
    opacity: 0.85;
  }

  /* ── États de ligne ── */
  /* Ligne dont le panneau de pistes est déplié : légère teinte, sans bordure
     basse pour qu'elle se lise comme un seul bloc avec son panneau. Placé avant encodage / sélection /
     focus : ceux-ci gardent la priorité. */
  .row-expanded td {
    background: color-mix(in srgb, var(--color-text) 4%, transparent);
    border-bottom-color: transparent;
  }
  .row-encoding {
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
  }
  .row-encoding td {
    background: transparent !important;
  }
  .row-encoding.row-selected td {
    background: color-mix(in srgb, var(--color-accent) 14%, transparent) !important;
  }
  .row-encoding td:first-child {
    box-shadow: inset 3px 0 0 var(--color-accent);
  }
  .row-selected td {
    background: color-mix(in srgb, var(--color-accent) 9%, transparent);
  }
  .row-selected td:first-child {
    box-shadow: inset 2px 0 0 color-mix(in srgb, var(--color-accent) 70%, transparent);
  }
  .row-clickable {
    cursor: pointer;
  }
  .row-clickable:hover td {
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }
  .row-sel-mode {
    cursor: pointer;
  }
  .row-sel-mode:hover td {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }
  .row-sel-disabled {
    cursor: default;
    opacity: 0.45;
  }

  /* Alerte « source AV1/HEVC mais profil pas en copie » : teinte sur le <tr>
     (les cellules sélection/survol se superposent en alpha, elle reste visible)
     + liseré de 3 px sur la 1re cellule. */
  :global(tbody) tr.row-copy-warn {
    background: color-mix(in srgb, var(--color-warning) 9%, transparent);
  }
  :global(tbody) tr.row-copy-warn td:first-child {
    box-shadow: inset 3px 0 0 var(--color-warning);
  }

  /* Ligne focalisée (curseur clavier) */
  .row-focused td {
    outline: none;
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
  }
  .row-focused td:first-child {
    box-shadow: inset 2px 0 0 var(--color-accent);
  }
  tr:focus {
    outline: none;
  }

  /* Point coloré indiquant le type de sélection */
  .sel-dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    margin-right: 5px;
    vertical-align: middle;
    flex-shrink: 0;
  }
  .encode-dot { background: var(--color-accent); }
  .extract-dot { background: var(--color-success); }

  /* ── Cellules ── */
  .num {
    text-align: center;
    font-family: var(--font-mono), monospace;
    font-variant-numeric: tabular-nums;
    color: var(--color-subtext);
  }

  /* Tags langue */
  .cell-lang-grid {
    display: grid;
    grid-template-columns: repeat(2, auto);
    gap: 2px;
    justify-content: center;
    justify-items: center;
    max-height: calc(2 * (1.4em + 4px) + 2px); /* 2 lignes de tags */
    overflow: hidden;
  }
  .cell-lang-tag {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.03em;
    padding: 1px 5px;
    border-radius: var(--radius-xs, 4px);
    border: 1px solid transparent;
    line-height: 1.4;
    white-space: nowrap;
  }
  .cell-lang-tag--off {
    color: var(--color-subtext2);
    background: color-mix(in srgb, var(--color-border) 35%, transparent);
    opacity: 0.55;
  }
  .cell-lang-tag--on {
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, transparent);
    color: var(--color-accent);
  }
  .cell-lang-tag--sub {
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 28%, transparent);
    color: var(--color-success);
  }
  /* Préréglage : discret quand il vient du réglage global, accentué quand il est propre au fichier */
  .preset-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    max-width: 100%;
    padding: 1px 7px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--color-border) 25%, transparent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    line-height: 1.4;
    white-space: nowrap;
    color: var(--color-subtext);
  }
  .preset-pill-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .preset-cell { container-type: inline-size; display: flex; justify-content: center; min-width: 0; }
  @container (max-width: 72px) {
    .preset-pill--icon .preset-pill-text { display: none; }
    .preset-pill--icon { padding: 2px 5px; }
  }
  .preset-pill--own {
    font-weight: 600;
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, transparent);
  }
  .preset-pill--missing {
    color: var(--color-warning);
    border-color: color-mix(in srgb, var(--color-warning) 35%, transparent);
  }
  .cell-override-dot {
    font-size: var(--fs-2xs);
    color: var(--color-warning);
    line-height: 1;
    align-self: flex-start;
    margin-top: 2px;
  }

  /* Statut */
  .td-status { white-space: nowrap; }
  .fail-summary {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    margin-top: 3px;
    max-width: 220px;
    margin-inline: auto;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    line-height: 1.2;
    color: var(--color-danger);
    cursor: help;
  }
  .fail-summary--note { color: var(--color-warning); }
  .fail-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .status-stack { display: flex; flex-direction: column; align-items: center; gap: 3px; }
  /* Les badges (gain, score, « plus lourd », « copie ») passent à la ligne quand la
     colonne Statut est étroite (fenêtre réduite) au lieu d'être rognés par `td { overflow: hidden }`. */
  .status-inline {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 3px 6px;
    max-width: 100%;
  }
  /* Temps d'encodage dans la pastille : même ligne que le gain, un ton plus discret. */
  /* Colonne Statut étroite : le temps passe en format court (« 4m12 »), puis la pastille perd son ✓. */
  .status-cell { container-type: inline-size; }
  .time-short { display: none; }
  @container (max-width: 130px) {
    .time-full { display: none; }
    .time-short { display: inline; }
    .status-time { font-size: 0.92em; }
  }
  @container (max-width: 80px) {
    .status-cell :global(.status-check) { display: none; }
  }
  .status-time { font-weight: 500; opacity: 0.8; font-variant-numeric: tabular-nums; }
  .copy-done-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    line-height: 1.4;
    padding: 0 6px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    white-space: nowrap;
    cursor: help;
  }
  .size-guard-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    line-height: 1.4;
    padding: 0 6px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--color-warning) 35%, var(--color-border));
    background: color-mix(in srgb, var(--color-warning) 10%, var(--color-panel));
    color: var(--color-warning);
    white-space: nowrap;
    cursor: help;
  }
  .status-eta { font-weight: 500; opacity: 0.8; font-variant-numeric: tabular-nums; }
  @container (max-width: 90px) { .status-eta { display: none; } }
  .prog-bar-wrap {
    width: min(100%, 110px);
    height: 4px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 20%, transparent);
    overflow: hidden;
  }
  .prog-bar-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--color-accent);
    transition: width calc(0.35s * var(--motion-scale, 1)) ease-out;
    min-width: 4px;
  }
  .copy-warn-badge {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-warning);
    cursor: help;
    max-width: 100%;
    min-width: 0;
  }
  .copy-warn-label {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
</style>