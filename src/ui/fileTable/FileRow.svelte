<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { Badge } from "#components/base";
  import Num from "#components/Num.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { formatDuration } from "#lib/stores/naming";
  import { formatSize, formatTime } from "#lib/utils";
  import { effectiveLangs, activeLangs } from "#lib/fileTable/langs";
  import { columnsStore } from "#lib/fileTable/columns.store.svelte";
  import type { ColumnId } from "#lib/fileTable/columns";
  import {
    COLUMN_ALIGN, codecShortLabel, detectionMarker, mediaKindBadge, pickStatusSignal, signalReplacesStatusText,
    langChips, langChipCapacity, type StatusSignalKind,
  } from "#lib/fileTable/rowSignals";
  import {
    getStatusLabel,
    getStatusTone,
    getCopyWarning,
    getCodecBadge,
    getSubExtractStatus,
  } from "#lib/fileTable/statusView";
  import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { summarizeFailure } from "#lib/stores/encoding/errorExplain";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { formatQualityScoreExact } from "#lib/stores/encoding/qualityMetric";
  import StatusPill from "./StatusPill.svelte";
  import VerifyBadge from "#components/verify/VerifyBadge.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { sizeDeltaText, sizeGuardTooltip } from "#lib/stores/encoding/sizeGuard";
  import InlineRename from "./InlineRename.svelte";
  import { fileEditParts, fileEditTitle } from "#lib/stores/encoding/fileEdits";
  import { AlertTriangle, CircleCheck, CircleX, ShieldX, SlidersHorizontal, Gauge, Languages } from "@lucide/svelte";
  import { isStateSelectable } from "#lib/fileTable/selection";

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
    /**
     * Colonnes affichées, dans l'ordre (= `columnsStore.visibleIds`, comme l'en-tête). Les largeurs
     * (px) ne sont PAS lues ici : elles viennent du <colgroup> de FileTable, la même source que
     * l'en-tête, donc la ligne reste alignée dessus même en défilement horizontal.
     */
    columns: readonly ColumnId[];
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
    reorderable, editing, columns,
    onrowclick, onrowdblclick, onrowcontextmenu, onarmdrag,
    onstartrename, oncommitrename, oncancelrename,
  }: Props = $props();

  // ── État dérivé (lu depuis le store : seule cette ligne se réévalue) ────────
  // Modifications manuelles (pistes, langues, sous-titres externes, chapitres) → point « modifié » près du nom.
  let editParts = $derived(
    fileEditParts(file, {
      langSelection: encoder.fileSelAudio.has(file.path) || encoder.fileSelSubs.has(file.path),
      trackEdits: encoder.trackEdits[file.path],
      streamOverrides:
        Object.keys(encoder.audioOverrides[file.path] ?? {}).length +
        Object.keys(encoder.subOverrides[file.path] ?? {}).length,
    }),
  );
  let copyWarn = $derived(getCopyWarning(file, encoder.settingsFor(file.preset_id).videoMode, appearance.codecAlert, encoder.settingsFor(file.preset_id).videoCodec));
  // Codec cible H.264 (et HDR perdu) : réglages effectifs du fichier, pas seulement les globaux.
  let codecBadge = $derived(getCodecBadge(file, encoder.settingsFor(file.preset_id)));
  // Préréglage propre au fichier qui n'existe plus (le libellé global n'est pas utile ici).
  let presetCell = $derived(filePresetCell(encoder.filePresetState(file), "", null));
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
  // Échec d'encodage : cause FFmpeg résumée (dans l'infobulle du signal d'erreur).
  let failure = $derived(
    file.status === "error" && file.error_msg !== undefined
      ? summarizeFailure(file.error_msg)
      : null,
  );

  // ── Statut : UN seul signal (priorité figée dans `pickStatusSignal`) ───────
  let signal = $derived(
    pickStatusSignal({
      status: file.status,
      failure,
      verify: file.result?.verify,
      presetMissing: presetCell.missing,
      presetMissingMessage: presetCell.title,
      copyWarn,
      codecBadge,
      // Warning de piste agrégé : branché en B2 (la logique est encore dans TrackPanel.svelte).
      trackWarning: null,
    }),
  );
  // La progression en direct (analyse, encodage, extraction) n'est jamais remplacée par un signal.
  let shownSignal = $derived(signal && signalReplacesStatusText(file, isCurrentEncoding) ? signal : null);
  const SIGNAL_ICON: Record<StatusSignalKind, typeof CircleX> = {
    error: CircleX,
    verifyFailed: ShieldX,
    presetMissing: SlidersHorizontal,
    copyWarning: AlertTriangle,
    quality: Gauge,
    trackWarning: Languages,
  };
  /** Infobulle du signal : le libellé de statut (« Prêt », « Erreur »…) puis le message du signal. */
  let signalTip = $derived(shownSignal ? `${statusLabel}\n${shownSignal.message}` : "");

  // Infobulle de la pastille « Terminé » : temps, score de qualité, garde-fou taille, copie vidéo.
  // (Ces éléments étaient des badges dans la cellule ; la colonne Statut n'a plus la place.)
  let doneTip = $derived.by(() => {
    if (file.status !== "done" || !file.result) return "";
    const r = file.result;
    const lines = [r.encode_secs > 0 ? `${statusLabel} — temps d'encodage : ${formatDuration(r.encode_secs)}` : statusLabel];
    const q = formatQualityScoreExact(r.quality_metric, r.quality_score);
    if (q) lines.push(`Qualité (sortie comparée à la source) — ${q}`);
    if (r.size_guard) lines.push(sizeGuardTooltip(r.size_guard));
    if (file.video_copy) lines.push("Flux vidéo copié tel quel (remux) : pas de réencodage, donc un gain proche de 0 % est normal.");
    return lines.join("\n");
  });
  // Infobulle d'un fichier ignoré : raison + que faire.
  let skipTip = $derived.by(() => {
    if (file.status !== "skipped" || !file.skip_reason) return "";
    const how = file.skip_reason.startsWith("Sortie plus lourde")
      ? "Le réencodage n'a pas réduit la taille : la sortie a été supprimée et la source n'a pas été touchée. Changez la qualité (CRF) puis cliquez sur « Réessayer », ou désactivez le garde-fou dans Encodage › Vérification des encodages."
      : "Le fichier de sortie existe déjà : il n'est pas écrasé. Supprimez-le puis cliquez sur « Réessayer », ou choisissez Écraser / Numéroter dans Paramètres › Dossiers et chemins.";
    return `${file.skip_reason}\n${how}`;
  });

  // ── Type, codec, langues ────────────────────────────────────────────────────
  let kind = $derived(mediaKindBadge(detectProfileKey(file)));
  let kindMarker = $derived(detectionMarker(file));
  let codecText = $derived(codecShortLabel(file));
  // Sous-ligne du nom : ce qui distingue les fichiers d'un coup d'œil (type · S/E · définition · codec · durée).
  let subline = $derived(
    [
      kind.label,
      file.cleaned?.season_episode,
      file.cleaned?.resolution,
      codecText !== "—" ? codecText : "",
      file.duration_secs > 0 ? shortDuration(file.duration_secs) : "",
    ].filter(Boolean).join(" · "),
  );

  let audioLangs = $derived(
    effectiveLangs(file, "audio", encoder.audioOverrides, encoder.subOverrides),
  );
  let audioSel = $derived(encoder.fileSelAudio.get(file.path) ?? encoder.selAudio);
  let hasAudioOverride = $derived(encoder.fileSelAudio.has(file.path));
  // Langues réellement dans la sortie (cases cochées à la main comprises) : les autres sont « exclues ».
  let audioActive = $derived(
    activeLangs(file, "audio", audioSel, encoder.audioOverrides[file.path], encoder.trackEdits[file.path]),
  );
  let audioBadge = $derived(
    langChips(audioLangs, {
      excluded: audioLangs.filter((l) => !audioActive.has(l)),
      note: hasAudioOverride ? "pistes personnalisées" : undefined,
      capacity: langChipCapacity(columnsStore.fitted.audio),
      noun: "audio",
    }),
  );

  let subLangs = $derived(
    effectiveLangs(file, "subtitle", encoder.audioOverrides, encoder.subOverrides),
  );
  let subSel = $derived(encoder.fileSelSubs.get(file.path) ?? encoder.selSubs);
  let hasSubOverride = $derived(encoder.fileSelSubs.has(file.path));
  let subActive = $derived(
    activeLangs(file, "subtitle", subSel, encoder.subOverrides[file.path], encoder.trackEdits[file.path]),
  );
  let subBadge = $derived(
    langChips(subLangs, {
      excluded: subLangs.filter((l) => !subActive.has(l)),
      note: hasSubOverride ? "pistes personnalisées" : undefined,
      capacity: langChipCapacity(columnsStore.fitted.subs),
      noun: "sous-titre",
    }),
  );

  let rowTitle = $derived(
    inSelMode
      ? isSelectable
        ? isEncodeSelected ? "Désélectionner" : "Sélectionner"
        : "Fichier non prêt"
      : isSelectable ? "Ctrl+Clic pour sélectionner" : "",
  );
</script>

{#snippet langCell(b: ReturnType<typeof langChips>)}
  {#if b.empty}
    <span class="lang-none" title={b.title}>—</span>
  {:else}
    <span class="lang-chips" title={b.title}>
      {#each b.chips as c (c.code)}
        <Badge tone={c.excluded ? "off" : "on"} class={c.excluded ? "badge--compact lang-chip--excluded" : "badge--compact"} title={c.excluded ? `${c.name} — exclue de la sortie` : c.name}>{c.code}</Badge>
      {/each}
      {#if b.more > 0}<Badge tone="muted" class="badge--compact">+{b.more}</Badge>{/if}
    </span>
  {/if}
{/snippet}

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
    {canDrag ? 'row-draggable' : ''}
    {isDragOver ? 'row-drag-over' : ''}
    {isBeingDragged ? 'row-being-dragged' : ''}"
  tabindex="0"
  data-file-path={file.path}
  onpointerdown={(e) => { if (canDrag) onarmdrag(e, file.path); }}
  ondragstart={(e) => e.preventDefault()}
  oncontextmenu={(e) => onrowcontextmenu(e, file)}
  onclick={(e) => onrowclick(e, file)}
  ondblclick={(e) => onrowdblclick(e, file)}
  title={rowTitle}
>
  {#each columns as id (id)}
    {#if id === "name"}
      <!-- Nom de sortie -->
      <td
        class="cell cell-{COLUMN_ALIGN[id]} td-name"
        ondblclick={(e) => {
          // Isolé du dblclick de la ligne (qui ouvre le panneau d'info) :
          // double-clic sur le nom = renommage inline, pas l'aperçu.
          e.stopPropagation();
          if ((e.target as HTMLElement).closest("button")) return;
          onstartrename(file);
        }}
      >
        <div class="name-stack">
        <div class="td-name-inner">
          {#if editing}
            <InlineRename
              initialValue={file.output_name}
              oncommit={oncommitrename}
              oncancel={oncancelrename}
            />
          {:else}
            <span
              class="truncate block file-name"
              title={file.output_name + file.output_ext}
            >
              {#if inSelMode && isEncodeSelected}
                <span class="sel-dot encode-dot" aria-hidden="true"></span>
              {:else if inSelMode && isExtractSelected}
                <span class="sel-dot extract-dot" aria-hidden="true"></span>
              {/if}
              {file.output_name}{file.output_ext}
            </span>
            <!-- Point « modifié » : hors du span tronqué, il reste visible même si le nom est coupé. -->
            {#if editParts.length > 0}
              <span class="name-dot" role="img" aria-label={fileEditTitle(editParts)} title={fileEditTitle(editParts)}></span>
            {/if}
            <!-- Rapport de vérification : à droite du nom (1 seule ligne, ne gonfle pas la colonne Statut). -->
            {#if file.status === "done" && file.result?.verify}
              <span class="name-verify">
                <VerifyBadge report={file.result.verify} compact onopen={() => inspector.showVerification(file.path)} />
              </span>
            {/if}
          {/if}
        </div>
        {#if !editing && subline}
          <div class="name-sub" title={subline}>{subline}</div>
        {/if}
        </div>
      </td>

    {:else if id === "status"}
      <!-- Statut : un seul signal (icône + infobulle) ; sans signal, le texte de statut habituel. -->
      <td class="cell cell-{COLUMN_ALIGN[id]} td-status">
        <div class="status-row">
          {#if isCurrentEncoding && encoder.progress}
            {@const pg = encoder.progress!}
            <div class="status-cell"><div class="status-stack">
              <StatusPill tone="accent" spinner="line" paused={encoder.paused}>
                <span class="sr-only">{statusLabel} </span><Num value={Math.round(pg.percent)} suffix="%" />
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
            <StatusPill tone="muted" paused>Extraction en pause</StatusPill>
          {:else if file.sub_extract_status === "extracting"}
            <StatusPill tone="accent" spinner="ring" spinnerSpeed={0.9}>Extraction…</StatusPill>
          {:else if shownSignal}
            {@const SignalIcon = SIGNAL_ICON[shownSignal.kind]}
            <span
              class="status-signal {shownSignal.tone === 'danger' ? 'text-danger' : 'text-warning'}"
              role="img"
              aria-label={signalTip.split("\n")[0] + " — " + shownSignal.message.split("\n")[0]}
              title={signalTip}
            >
              <SignalIcon class="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          {:else if file.status === "done" && file.result}
            {@const gain = sizeDeltaText(file.result.original_mb, file.result.encoded_mb)}
            <div class="status-cell">
              <span class="status-inline" title={doneTip}>
                <!-- Un seul statut « ✓ -75.8% » (glyphe + texte) ; « Terminé » reste dans l'infobulle et pour les lecteurs d'écran. -->
                <StatusPill tone="success">
                  {#if gain === "—"}{statusLabel}{:else}<span class="sr-only">{statusLabel} </span>{gain}{/if}
                  {#if file.result.encode_secs > 0}
                    <span class="status-time"><span aria-hidden="true">·</span> <span class="sr-only">temps d'encodage </span><span class="time-full">{formatDuration(file.result.encode_secs)}</span><span class="time-short" aria-hidden="true">{shortDuration(file.result.encode_secs)}</span></span>
                  {/if}
                </StatusPill>
              </span>
            </div>
          {:else}
            <span class="status-inline" title={skipTip || undefined}>
              <StatusPill tone={statusTone} soft={file.status === "ready" && !isPending}>{statusLabel}</StatusPill>
            </span>
          {/if}

          {#if subStatus.label}
            <span class="text-body {subStatus.color} inline-flex items-center gap-0.5">
              {#if file.sub_extract_status === "done"}
                <CircleCheck class="w-2.5 h-2.5" />
              {:else if file.sub_extract_status === "error"}
                <AlertTriangle class="w-2.5 h-2.5" />
              {/if}
              {subStatus.label}
            </span>
          {/if}
        </div>
      </td>

    {:else if id === "size"}
      <td class="cell cell-{COLUMN_ALIGN[id]} td-num">
        {#if file.status === "done" && file.result && file.result.encoded_mb > 0}
          <span class="size-stack" title={`Source : ${formatSize(file.result.original_mb)} → sortie : ${formatSize(file.result.encoded_mb)}`}>
            <span class="size-to">{formatSize(file.result.encoded_mb)}</span>
            <span class="size-from">{formatSize(file.result.original_mb)}</span>
          </span>
        {:else}
          {file.size_mb > 0 ? formatSize(file.size_mb) : "—"}
        {/if}
      </td>

    {:else if id === "mediaKind"}
      <td class="cell cell-{COLUMN_ALIGN[id]}">
        <Badge class="badge--compact" title={kindMarker ? `${kind.title} — ${kindMarker.label}` : kind.title}>
          {kind.label}{#if kindMarker}<span class="kind-marker" role="img" aria-label={kindMarker.label}>{kindMarker.glyph}</span>{/if}
        </Badge>
      </td>

    {:else if id === "codec"}
      <td class="cell cell-{COLUMN_ALIGN[id]} td-meta">
        <span title={codecText === "—" ? undefined : `Codec vidéo de la source : ${codecText}`}>{codecText}</span>
      </td>

    {:else if id === "audio"}
      <td class="cell cell-{COLUMN_ALIGN[id]}">
        {#if file.status === "analysing"}
          <Loader variant="dots" size={24} speed={1.2} color="var(--color-accent)" />
        {:else}
          {@render langCell(audioBadge)}
        {/if}
      </td>

    {:else if id === "subs"}
      <td class="cell cell-{COLUMN_ALIGN[id]}">
        {#if file.status === "analysing"}
          <Loader variant="dots" size={24} speed={1.2} color="var(--color-accent)" />
        {:else}
          {@render langCell(subBadge)}
        {/if}
      </td>
    {/if}
  {/each}
  <!-- Colonne vide de fin (voir FileTable) : prolonge le fond de la ligne sur toute la largeur. -->
  <td class="cell cell-filler" aria-hidden="true"></td>
</tr>

<style>
  /* Pas d'animation d'entrée des lignes : elles apparaissent à leur place (audit UI, quick win 4). */
  :global(tbody) tr {
    height: var(--row-h, 44px);
    max-height: var(--row-h, 44px);
    /* Empêche la sélection de texte au Shift+clic / double-clic */
    user-select: none;
  }
  :global(tbody) td {
    overflow: hidden;
    white-space: nowrap;
    padding-top: 0;
    padding-bottom: 0;
    border-bottom: 1px solid var(--row-line);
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

  /* ── Cellules ──
     Largeurs : portées par le <colgroup> de FileTable (table-layout: fixed), jamais par les cellules.
     Padding 8 px (12 px en global) pour que les colonnes étroites (Audio / Sub, 40–50 px) tiennent. */
  td.cell { padding: 0 8px; }
  td.cell-start  { text-align: left; }
  td.cell-center { text-align: center; }
  td.cell-end    { text-align: right; }
  .td-num { font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .td-meta { color: var(--color-subtext); }
  /* Taille d'un fichier terminé : sortie en évidence, source barrée dessous. */
  .size-stack { display: inline-flex; flex-direction: column; align-items: flex-end; line-height: 1.25; }
  .size-to { color: var(--color-success); font-weight: 600; font-size: var(--fs-md); }
  .size-from { font-size: var(--fs-xs); color: var(--color-subtext2); text-decoration: line-through; }

  /* Nom sur deux niveaux : titre, puis métadonnées discrètes. */
  .name-stack { display: flex; flex-direction: column; justify-content: center; gap: 1px; min-width: 0; }
  .name-sub { font-size: var(--fs-xs); color: var(--color-subtext2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.3; }
  .cell-filler { padding: 0; }

  /* Étiquettes de langue (Audio / Sous-titres) : une ligne, jamais de retour à la ligne. */
  /* Langues en texte brut (« jpn fre »), police de l'interface, séparées par un espace. */
  .lang-chips { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; vertical-align: middle; }
  .lang-chips :global(.lang-chip--excluded) { text-decoration: line-through; }
  .lang-none { color: var(--color-subtext2); }

  /* ── Colonne nom ── */
  .file-name { color: var(--color-text); font-size: var(--fs-md); }
  .td-name { position: relative; }
  .td-name-inner {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    min-width: 0; /* indispensable pour que le span "truncate" enfant puisse rétrécir dans le flex */
  }
  .td-name-inner > span.truncate {
    flex: 0 1 auto;
    min-width: 0;
  }
  .name-verify { flex: 0 0 auto; display: inline-flex; }
  /* Point « modifié » : disque de 4 px (accent) dans une zone de survol de 12 px pour l'infobulle. */
  .name-dot {
    flex: 0 0 auto;
    box-sizing: content-box;
    width: 4px;
    height: 4px;
    padding: 4px;
    border-radius: 50%;
    background: var(--color-accent);
    background-clip: content-box;
    cursor: help;
  }

  /* ── États de ligne ── */
  .row-encoding {
    background: color-mix(in srgb, var(--color-accent) 11%, transparent);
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
    background: var(--row-selected);
  }
  .row-selected td:first-child {
    box-shadow: var(--sh-row-bar);
  }
  .row-clickable:hover td {
    background: var(--row-hover);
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
    background: var(--row-selected);
  }
  .row-focused td:first-child {
    box-shadow: var(--sh-row-bar-strong);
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

  /* Statut : icône de signal unique (couleur par utilitaire text-danger / text-warning). */
  .status-signal { display: inline-flex; align-items: center; justify-content: center; cursor: help; }
  .td-status { white-space: nowrap; }
  .status-row { display: flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; overflow: hidden; }
  .status-stack { display: flex; flex-direction: column; align-items: center; gap: 3px; }
  /* Les badges (gain, score, « plus lourd », « copie ») passent à la ligne quand la
     colonne Statut est étroite (fenêtre réduite) au lieu d'être rognés par `td { overflow: hidden }`. */
  .status-inline {
    display: inline-flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: center;
    gap: 6px;
    max-width: 100%;
  }
  /* Temps d'encodage dans la pastille : même ligne que le gain, un ton plus discret. */
  /* Colonne Statut étroite : le temps passe en format court (« 4m12 »), puis le statut perd son glyphe. */
  .status-cell { container-type: inline-size; }
  .time-short { display: none; }
  @container (max-width: 130px) {
    .time-full { display: none; }
    .time-short { display: inline; }
    .status-time { font-size: 0.92em; }
  }
  @container (max-width: 80px) {
    .status-cell :global(.status-glyph) { display: none; }
  }
  .status-time { font-weight: 500; opacity: 0.8; font-variant-numeric: tabular-nums; }
  .status-eta { font-weight: 500; opacity: 0.8; font-variant-numeric: tabular-nums; }
  @container (max-width: 90px) { .status-eta { display: none; } }
  .prog-bar-wrap {
    width: min(100%, 120px);
    height: 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 20%, transparent);
    overflow: hidden;
  }
  .prog-bar-fill {
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--color-accent2), var(--color-accent));
    transition: width calc(0.35s * var(--motion-scale, 1)) ease-out;
    min-width: 4px;
  }

  /* Marqueur de source du type (✓ base · ✎ corrigé · ? non vérifié) : glyphe texte, police système Windows 11. */
  .kind-marker { margin-left: 0.25em; font-family: "Segoe UI Symbol", "Segoe UI", sans-serif; opacity: 0.8; }
</style>