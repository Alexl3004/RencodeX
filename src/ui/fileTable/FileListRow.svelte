<!--
  FileListRow — ligne de la LISTE à une colonne (étape 1A ; branchée dans FileTable à l'étape 1B). Même contrat de
  props / callbacks que FileRow (conservé tel quel jusqu'à la suppression de FileRow, étape 1C).

  ── Inventaire de FileRow.svelte (625 lignes) → où chaque information / interaction atterrit ici ──
  Les numéros de FileRow renvoient à la ligne de la source ; « = » : repris à l'identique (même
  dérivation, même helper) ; « → » : même information, autre emplacement.

  INFORMATIONS
   1. Nom de sortie + extension (l. 298)              → ligne 1, ellipsis, titre = nom complet ; numéro d'épisode en gras (nouveau)
   2. Sous-ligne du nom (l. 178-186, 312)             → ligne 2 atténuée : type · SxxExx · résolution · codec vidéo · durée
                                                         + conteneur · codec audio (rowModel.sublineText) ; masquée pendant le renommage (=)
   3. Colonne Type (badge + marqueur ✓ ✎ ?, l. 396)  → libellé du type = début de la ligne 2 ; marqueur de détection collé
                                                         à ce libellé (detectionMarker, role="img" + aria-label, infobulle « type — marqueur ») (=)
   4. Colonne Codec (l. 403)                          → segment de la ligne 2 (codecShortLabel) ; absent tant que non analysé
   5. Taille (l. 385-392)                             → pastille Taille : « sortie / source barrée » si terminé, sinon taille source, « — » si inconnue (=)
   6. Audio (l. 408-413)                              → pastille Audio : « fre +7 » (langSummaryLabel), infobulle = toutes les langues
                                                         (langChips().title), grisée/barrée si exclue de la sortie, « — » si aucune,
                                                         Loader « dots » pendant l'analyse (=)
   7. Sous-titres (l. 416-423)                        → pastille Sous-titres : même rendu que l'audio (=)
   8. Point « modifié » (l. 301-303)                  → à droite du nom (fileEditParts / fileEditTitle) (=)
   9. Badge de vérification (l. 305-309)              → à droite du nom, fichier terminé avec rapport (VerifyBadge compact → inspector.showVerification) (=)
  10. Statut en direct : progression d'encodage (%, ETA, barre, pause) (l. 322-334) → zone d'état à droite (=)
  11. Statut « Analyse » (l. 335)                     → zone d'état (=)
  12. Extraction de sous-titres : en pause / en cours (l. 337-340) → zone d'état (=)
  13. Signal d'alerte UNIQUE par priorité (l. 126-150, 341-350) : erreur > vérification en échec > préréglage introuvable >
      alerte copie / H.264 (+ HDR perdu) > qualité > warning de piste → icône + infobulle « libellé de statut + message » (=, pickStatusSignal)
  14. Fichier terminé : gain « ✓ -75.8% » + temps d'encodage plein / court + infobulle (temps, qualité, garde-fou, remux) (l. 154-163, 351-363) → zone d'état (=)
  15. Fichier ignoré : infobulle raison + marche à suivre (l. 165-171, 365) → zone d'état (=)
  16. Autres statuts : StatusPill (libellé + ton ; « Prêt » neutre sauf en file) (l. 366) → zone d'état (=)
  17. Statut d'extraction des sous-titres (« Extraits », « Erreur extraction ») avec icône (l. 370-379) → zone d'état (=)
  18. Teinte d'alerte « source déjà HEVC/AV1 mais profil pas en copie » (copyWarn.tint) + liseré (l. 253, 547-552) → fond teinté + border-left d'alerte (=)
  19. Ligne en cours d'encodage : fond teinté + liseré d'accent (l. 247, 515-526) → fond teinté + border-left d'accent (=)
  20. Point de sélection « encodage » / « extraction » devant le nom en mode sélection (l. 293-297) → conservé (=)

  INTERACTIONS
  21. Clic de ligne / double-clic de ligne (l. 263-264)                      → onrowclick / onrowdblclick (=)
  22. Menu contextuel (l. 262)                                              → onrowcontextmenu (=)
  23. Double-clic sur le nom = renommage inline, isolé du double-clic de ligne (l. 272-278) → conservé (stopPropagation, ignore les <button>) (=)
  24. Renommage inline : InlineRename (valeur initiale = output_name, oncommit / oncancel) (l. 282-287) → conservé (=)
  25. Armement du glisser-déposer (pointerdown, canDrag = reorderable ∧ hors mode sélection ∧ ready|queued) (l. 112-114, 260) → onarmdrag (RowDragController.arm) (=)
  26. dragstart natif neutralisé (pointer events, pas de DnD natif) (l. 261) → conservé (=)
  27. États de drag : survol de dépôt (contour pointillé), ligne déplacée (opacité), touch-action (l. 450-459) → conservés (=)
  28. attribut data-file-path (scroll, drag, mesure de hauteur) (l. 259)    → conservé sur l'élément role="option" (voir « branchement »)
  29. tabindex="0" + ligne focalisée au clavier (isFocused) (l. 258, 254, 554-565) → conservés ; focus visible (contour d'accent) + fond + liseré renforcé
      Entrée : PAS de gestionnaire sur la ligne. Entrée = action d'état du fichier focalisé (« Encoder / relancer »), portée par le
      raccourci configurable « file-encode » (ShortcutManager → FileTable.onStateShortcut) : un « Entrée = clic » ici la doublerait.
  30. Sélection (isSelected = encodage ∨ état ∨ extraction), mode sélection, ligne non sélectionnable grisée (l. 98-110, 229, 536-542) → conservés ;
      aria-selected + aria-disabled ; AUCUNE case à cocher (FileRow n'en a pas non plus : sélection = fond + liseré)
  31. Infobulle de ligne (« Ctrl+Clic pour sélectionner », « Désélectionner »…) (l. 223-229) → conservée (=)
  32. Pas de sélection de texte au Shift+clic / double-clic (l. 435) → user-select: none

  NOUVEAU (hors équivalence) : épisode en gras ; conteneur + codec audio sur la ligne 2 ; mise en page sur deux lignes ;
  sous 760 px (container query) les pastilles passent sous la ligne 2.

  ── Non repris volontairement (colonnes) ──
  `columns`, les largeurs de colonnes (<colgroup>) et `columnsStore.fitted` n'existent pas dans une liste : la prop `columns`
  est acceptée (même contrat) mais ignorée. Les étiquettes de langue ne dépendent donc plus de la largeur d'une colonne :
  le résumé « fre +7 » est constant.

  ── Branchement (FileTable, étape 1B) ──
  - Le parent fournit role="listbox" + data-file-list ; ce composant rend un wrapper role="none" (porteur du container query)
    autour de l'élément role="option".
  - RowDragController : itemSelector "[data-file-path]". Mesure / défilement de FileTable : même sélecteur.
  - Hauteur : `--list-row-h` (repli `--row-h-done`, 56 px × échelle d'affichage) ; elle change sous 760 px de largeur (pastilles
    sous la ligne 2) : FileTable remesure donc une ligne réelle à chaque changement de largeur.
-->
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
  import type { ColumnId } from "#lib/fileTable/columns";
  import {
    detectionMarker, mediaKindBadge, pickStatusSignal, signalReplacesStatusText, langChips, type StatusSignalKind,
  } from "#lib/fileTable/rowSignals";
  import { sublineSplit, langSummaryLabel, shortDuration, splitNameForEpisode, SUBLINE_SEP } from "#lib/fileTable/rowModel";
  import { getStatusLabel, getStatusTone, getCopyWarning, getCodecBadge, getSubExtractStatus } from "#lib/fileTable/statusView";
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
  import { AlertTriangle, CircleCheck, CircleX, ShieldX, SlidersHorizontal, Gauge, Languages, Volume2, Captions } from "@lucide/svelte";
  import { isStateSelectable } from "#lib/fileTable/selection";

  // Même contrat que FileRow (cf. FileRow.svelte l. 37-63). `columns` est ignorée ici : voir l'en-tête.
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
    /** Sans objet dans une liste (pas de colonnes) ; acceptée pour garder le même contrat que FileRow. */
    columns?: readonly ColumnId[];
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
    reorderable, editing,
    onrowclick, onrowdblclick, onrowcontextmenu, onarmdrag,
    onstartrename, oncommitrename, oncancelrename,
  }: Props = $props();

  // ── État dérivé (identique à FileRow : lu depuis le store, seule cette ligne se réévalue) ──────────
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
  let codecBadge = $derived(getCodecBadge(file, encoder.settingsFor(file.preset_id)));
  let presetCell = $derived(filePresetCell(encoder.filePresetState(file), "", null));
  let subStatus = $derived(getSubExtractStatus(file));

  let isEncodeEligible = $derived(file.status === "ready");
  let isStateEligible = $derived(isStateSelectable(file));
  let isStateChecked = $derived(encoder.selectedForState.has(file.path));
  let isSelectable = $derived(isEncodeEligible || isStateEligible);
  let isEncodeSelected = $derived(encoder.selectedForEncoding.has(file.path) || isStateChecked);
  let isExtractSelected = $derived(encoder.selectedForExtraction.has(file.path));
  let inExtractMode = $derived(encoder.extractSelectionMode);
  let inSelMode = $derived(encoder.encodeSelectionMode || inExtractMode);
  let isSelected = $derived(isEncodeSelected || isExtractSelected);

  // Sans tri actif, hors mode sélection, ready/queued uniquement (jamais celui en cours).
  let canDrag = $derived(
    reorderable && !inSelMode && (file.status === "ready" || file.status === "queued"),
  );

  let statusLabel = $derived(getStatusLabel(file.status, encoder.paused, isPending));
  let statusTone = $derived(getStatusTone(file.status, encoder.paused, isPending));
  let failure = $derived(
    file.status === "error" && file.error_msg !== undefined
      ? summarizeFailure(file.error_msg)
      : null,
  );

  // Statut : UN seul signal (priorité figée dans `pickStatusSignal`), jamais à la place de la progression en direct.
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
  let shownSignal = $derived(signal && signalReplacesStatusText(file, isCurrentEncoding) ? signal : null);
  const SIGNAL_ICON: Record<StatusSignalKind, typeof CircleX> = {
    error: CircleX,
    verifyFailed: ShieldX,
    presetMissing: SlidersHorizontal,
    copyWarning: AlertTriangle,
    quality: Gauge,
    trackWarning: Languages,
  };
  let signalTip = $derived(shownSignal ? `${statusLabel}\n${shownSignal.message}` : "");

  // Infobulle de la pastille « Terminé » : temps, score de qualité, garde-fou taille, copie vidéo.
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

  // ── Type, ligne 2, nom ──────────────────────────────────────────────────────────────────────────
  let kind = $derived(mediaKindBadge(detectProfileKey(file)));
  let kindMarker = $derived(detectionMarker(file));
  let sub = $derived(sublineSplit(file, detectProfileKey(file)));
  let subText = $derived(sub.lead + (sub.rest ? SUBLINE_SEP + sub.rest : ""));
  let kindTitle = $derived(kindMarker ? `${kind.title} — ${kindMarker.label}` : kind.title);
  let nameSegments = $derived(splitNameForEpisode(file.output_name, file.cleaned?.season_episode));

  // ── Langues (mêmes dérivations que FileRow ; capacité 1 → « fre +N ») ───────────────────────────────
  let audioLangs = $derived(effectiveLangs(file, "audio", encoder.audioOverrides, encoder.subOverrides));
  let audioSel = $derived(encoder.fileSelAudio.get(file.path) ?? encoder.selAudio);
  let hasAudioOverride = $derived(encoder.fileSelAudio.has(file.path));
  let audioActive = $derived(
    activeLangs(file, "audio", audioSel, encoder.audioOverrides[file.path], encoder.trackEdits[file.path]),
  );
  let audioBadge = $derived(
    langChips(audioLangs, {
      excluded: audioLangs.filter((l) => !audioActive.has(l)),
      note: hasAudioOverride ? "pistes personnalisées" : undefined,
      capacity: 1,
      noun: "audio",
    }),
  );

  let subLangs = $derived(effectiveLangs(file, "subtitle", encoder.audioOverrides, encoder.subOverrides));
  let subSel = $derived(encoder.fileSelSubs.get(file.path) ?? encoder.selSubs);
  let hasSubOverride = $derived(encoder.fileSelSubs.has(file.path));
  let subActive = $derived(
    activeLangs(file, "subtitle", subSel, encoder.subOverrides[file.path], encoder.trackEdits[file.path]),
  );
  let subBadge = $derived(
    langChips(subLangs, {
      excluded: subLangs.filter((l) => !subActive.has(l)),
      note: hasSubOverride ? "pistes personnalisées" : undefined,
      capacity: 1,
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

{#snippet langPill(b: ReturnType<typeof langChips>, label: string)}
  {#if b.empty}
    <span class="lang-none" title={b.title} aria-label="{label} : aucune">—</span>
  {:else}
    <Badge
      tone={b.chips[0].excluded ? "off" : "on"}
      class={b.chips[0].excluded ? "badge--compact lang-chip--excluded" : "badge--compact"}
      title={b.title}
      aria-label="{label} : {langSummaryLabel(b)}"
    >{langSummaryLabel(b)}</Badge>
  {/if}
{/snippet}

<!-- Wrapper : porte le container query (un conteneur ne peut pas restyler sa propre hauteur). -->
<div class="frow-wrap" role="none">
  <div
    class="frow group transition-colors
      {isCurrentEncoding ? 'is-encoding' : ''}
      {isSelected ? 'is-selected' : ''}
      {inSelMode && isSelectable ? 'is-sel-mode' : ''}
      {!inSelMode ? 'is-clickable' : ''}
      {inSelMode && !isSelectable ? 'is-sel-disabled' : ''}
      {copyWarn?.tint ? 'is-copy-warn' : ''}
      {isFocused ? 'is-focused' : ''}
      {canDrag ? 'is-draggable' : ''}
      {isDragOver ? 'is-drag-over' : ''}
      {isBeingDragged ? 'is-being-dragged' : ''}"
    role="option"
    aria-selected={isSelected}
    aria-disabled={inSelMode && !isSelectable ? true : undefined}
    tabindex="0"
    data-file-path={file.path}
    onpointerdown={(e) => { if (canDrag) onarmdrag(e, file.path); }}
    ondragstart={(e) => e.preventDefault()}
    oncontextmenu={(e) => onrowcontextmenu(e, file)}
    onclick={(e) => onrowclick(e, file)}
    ondblclick={(e) => onrowdblclick(e, file)}
    title={rowTitle}
  >
    <!-- Gauche : ligne 1 (nom) + ligne 2 (méta). Double-clic = renommage inline, isolé du double-clic de ligne. -->
    <div
      class="frow-main"
      role="none"
      ondblclick={(e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).closest("button")) return;
        onstartrename(file);
      }}
    >
      <div class="frow-name-line">
        {#if editing}
          <InlineRename
            initialValue={file.output_name}
            oncommit={oncommitrename}
            oncancel={oncancelrename}
          />
        {:else}
          <span class="truncate block file-name" title={file.output_name + file.output_ext}>
            {#if inSelMode && isEncodeSelected}
              <span class="sel-dot encode-dot" aria-hidden="true"></span>
            {:else if inSelMode && isExtractSelected}
              <span class="sel-dot extract-dot" aria-hidden="true"></span>
            {/if}
            {#each nameSegments as seg}{#if seg.strong}<strong class="ep">{seg.text}</strong>{:else}{seg.text}{/if}{/each}{file.output_ext}
          </span>
          <!-- Point « modifié » : hors du span tronqué, il reste visible même si le nom est coupé. -->
          {#if editParts.length > 0}
            <span class="name-dot" role="img" aria-label={fileEditTitle(editParts)} title={fileEditTitle(editParts)}></span>
          {/if}
          {#if file.status === "done" && file.result?.verify}
            <span class="name-verify">
              <VerifyBadge report={file.result.verify} compact onopen={() => inspector.showVerification(file.path)} />
            </span>
          {/if}
        {/if}
      </div>
      {#if !editing && subText}
        <div class="frow-sub" title={kindMarker ? `${subText} — ${kindMarker.label}` : subText}>
          <span title={kindTitle}>{sub.lead}{#if kindMarker}<span class="kind-marker" role="img" aria-label={kindMarker.label}>{kindMarker.glyph}</span>{/if}</span>{#if sub.rest}{SUBLINE_SEP}{sub.rest}{/if}
        </div>
      {/if}
    </div>

    <!-- Droite : Taille · Audio · Sous-titres · état (progression / signal / statut). -->
    <div class="frow-side">
      <span class="frow-size">
        {#if file.status === "done" && file.result && file.result.encoded_mb > 0}
          <span class="size-stack" title={`Source : ${formatSize(file.result.original_mb)} → sortie : ${formatSize(file.result.encoded_mb)}`}>
            <span class="size-to">{formatSize(file.result.encoded_mb)}</span>
            <span class="size-from">{formatSize(file.result.original_mb)}</span>
          </span>
        {:else}
          {file.size_mb > 0 ? formatSize(file.size_mb) : "—"}
        {/if}
      </span>

      <span class="frow-lang">
        <Volume2 class="lang-icon" aria-hidden="true" />
        {#if file.status === "analysing"}
          <Loader variant="dots" size={24} speed={1.2} color="var(--color-accent)" />
        {:else}
          {@render langPill(audioBadge, "Audio")}
        {/if}
      </span>

      <span class="frow-lang">
        <Captions class="lang-icon" aria-hidden="true" />
        {#if file.status === "analysing"}
          <Loader variant="dots" size={24} speed={1.2} color="var(--color-accent)" />
        {:else}
          {@render langPill(subBadge, "Sous-titres")}
        {/if}
      </span>

      <!-- État : même cascade que la colonne Statut de FileRow. -->
      <div class="frow-status">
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
              <div class="prog-bar-fill" style:width="{pg.percent}%"></div>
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
    </div>
  </div>
</div>

<style>
  /* ── Hauteur fixe, adaptée à la largeur ──
     `--list-row-h` (surchargeable) ; repli sur `--row-h-done` (56 px × échelle d'affichage). En dessous de 760 px,
     les pastilles passent sous la ligne 2 : la hauteur fixe grandit de `--list-row-extra`. */
  .frow-wrap {
    --frow-h: var(--list-row-h, var(--row-h-done, 56px));
    --list-row-extra: 30px;
    --frow-h-narrow: calc(var(--frow-h) + var(--list-row-extra));
    container-type: inline-size;
    container-name: frow;
    display: block;
  }
  /* Un conteneur ne peut pas restyler sa propre boîte : la requête agit sur la ligne (descendante). */
  @container frow (width < 760px) {
    .frow {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "main" "side";
      align-content: center;
      row-gap: var(--sp-2);
      height: var(--frow-h-narrow);
      max-height: var(--frow-h-narrow);
    }
    .frow-side { justify-content: flex-start; }
    .frow-status { margin-left: auto; }
  }

  .frow {
    /* Calques de fond : état (survol / sélection / focus) au-dessus de la teinte de base (en cours / alerte copie). */
    --frow-state: transparent;
    --frow-base: transparent;
    --frow-bar: transparent;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "main side";
    align-items: center;
    column-gap: var(--sp-6);
    box-sizing: border-box;
    height: var(--frow-h);
    max-height: var(--frow-h);
    padding: 0 var(--sp-5) 0 var(--sp-5);
    overflow: hidden;
    border-left: 3px solid var(--frow-bar);
    border-bottom: 1px solid var(--row-line);
    background-image:
      linear-gradient(var(--frow-state), var(--frow-state)),
      linear-gradient(var(--frow-base), var(--frow-base));
    /* Empêche la sélection de texte au Shift+clic / double-clic */
    user-select: none;
  }

  /* ── États (priorité croissante : survol < en cours < sélection < focus < alerte copie pour le liseré) ── */
  .frow.is-clickable:hover { --frow-state: var(--row-hover); }
  .frow.is-sel-mode:hover { --frow-state: var(--row-hover); }
  .frow.is-encoding { --frow-base: var(--row-selected); --frow-bar: var(--color-accent); }
  .frow.is-selected { --frow-state: var(--row-selected); --frow-bar: var(--color-accent); }
  .frow.is-focused { --frow-state: var(--row-selected); --frow-bar: var(--color-accent); }
  /* Alerte « source AV1/HEVC mais profil pas en copie » : teinte de fond + liseré d'alerte (l'emporte sur le liseré d'accent). */
  .frow.is-copy-warn {
    --frow-base: color-mix(in srgb, var(--color-warning) 9%, transparent);
    --frow-bar: var(--color-warning);
  }
  .frow.is-sel-disabled { cursor: default; opacity: 0.45; }

  /* Focus clavier réel : contour net (pas d'ombre), en plus de la ligne « curseur » ci-dessus. */
  .frow:focus { outline: none; }
  .frow:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; }

  /* ── Réordonnancement (pointer events, pas de drag&drop natif) ── */
  .frow.is-draggable { touch-action: none; }
  .frow.is-drag-over { outline: 2px dashed var(--color-accent); outline-offset: -2px; }
  .frow.is-being-dragged { opacity: 0.5; }

  /* ── Gauche : nom + méta ── */
  .frow-main { grid-area: main; display: flex; flex-direction: column; justify-content: center; gap: 1px; min-width: 0; }
  .frow-name-line { display: flex; align-items: center; gap: var(--sp-2); width: 100%; min-width: 0; }
  .frow-name-line > span.truncate { flex: 0 1 auto; min-width: 0; }
  .file-name { color: var(--color-text); font-size: var(--fs-md); }
  .ep { font-weight: 700; }
  .frow-sub {
    font-size: var(--fs-xs); line-height: 1.3; color: var(--color-subtext);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .name-verify { flex: 0 0 auto; display: inline-flex; }
  /* Point « modifié » : disque de 4 px (accent) dans une zone de survol de 12 px pour l'infobulle. */
  .name-dot {
    flex: 0 0 auto; box-sizing: content-box; width: 4px; height: 4px; padding: 4px;
    border-radius: 50%; background: var(--color-accent); background-clip: content-box; cursor: help;
  }
  /* Point coloré indiquant le type de sélection */
  .sel-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 5px; vertical-align: middle; flex-shrink: 0; }
  .encode-dot { background: var(--color-accent); }
  .extract-dot { background: var(--color-success); }
  /* Marqueur de source du type (✓ base · ✎ corrigé · ? non vérifié) : glyphe texte, police système Windows 11. */
  .kind-marker { margin-left: 0.25em; font-family: "Segoe UI Symbol", "Segoe UI", sans-serif; }

  /* ── Droite : pastilles + état ── */
  .frow-side { grid-area: side; display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-6); min-width: 0; }
  .frow-size { min-width: 64px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .frow-lang { display: inline-flex; align-items: center; gap: var(--sp-2); min-width: 64px; white-space: nowrap; }
  .frow-lang :global(.lang-icon) { width: 12px; height: 12px; flex: none; color: var(--color-subtext2); }
  .frow-lang :global(.lang-chip--excluded) { text-decoration: line-through; }
  .lang-none { color: var(--color-subtext); }
  /* Contraste ≥ 4.5:1 : --color-subtext2 tombe à ~4:1 sur une ligne survolée / sélectionnée / en alerte (thème par défaut),
     donc le texte atténué de la ligne utilise --color-subtext. Valable aussi pour les pastilles « muted » posées dans la ligne. */
  .frow :global(.status-chip--muted), .frow :global(.badge--muted) { color: var(--color-subtext); }
  /* Taille d'un fichier terminé : sortie en évidence, source barrée dessous. */
  .size-stack { display: inline-flex; flex-direction: column; align-items: flex-end; line-height: 1.25; }
  .size-to { color: var(--color-success); font-weight: 600; font-size: var(--fs-md); }
  .size-from { font-size: var(--fs-xs); color: var(--color-subtext); text-decoration: line-through; }

  /* ── État (reprise de la colonne Statut) ── */
  .frow-status { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-3); min-width: 120px; white-space: nowrap; overflow: hidden; }
  .status-signal { display: inline-flex; align-items: center; justify-content: center; cursor: help; }
  .status-stack { display: flex; flex-direction: column; align-items: center; gap: 3px; }
  .status-inline { display: inline-flex; flex-wrap: nowrap; align-items: center; justify-content: center; gap: var(--sp-3); max-width: 100%; }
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
  .prog-bar-wrap { width: min(100%, 120px); height: 8px; border-radius: 999px; background: var(--tint-accent); overflow: hidden; }
  .prog-bar-fill {
    height: 100%; border-radius: 999px;
    background: linear-gradient(90deg, var(--color-accent2), var(--color-accent));
    transition: width calc(0.35s * var(--motion-scale, 1)) ease-out;
    min-width: 4px;
  }
</style>
