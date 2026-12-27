<!--
  FileListRow — ligne de la liste de fichiers (deux lignes : nom + sous-ligne, pastilles et zone d'état à droite).

  INFORMATIONS
  - Ligne 1 : nom de sortie + extension (ellipsis, titre = nom complet), numéro d'épisode en gras, point « modifié »
    (fileEditParts / fileEditTitle), badge de vérification des fichiers terminés (VerifyBadge → inspector.showVerification).
  - Ligne 2 (atténuée, rowModel.sublineText) : type de média + marqueur de détection (detectionMarker), SxxExx, résolution,
    codec vidéo, durée, conteneur · codec audio ; masquée pendant le renommage.
  - Mode « une ligne » (direction Studio) : la ligne devient une ligne de tableau, avec une colonne Résolution
    (resolutionCell) alignée sur l'en-tête ; la sous-ligne est reprise dans l'infobulle du nom.
  - Sortie estimée (fichier prêt, fileEstimates) : Taille « source → ≈ sortie », et le gain attendu (« ≈ −52 % ») remplace
    « Prêt » dans l'état ; « Prêt · copie » en mode copie. Base de calcul dans l'infobulle.
  - Pastilles : Taille (« source barrée → sortie » si terminé, « — » si inconnue), Audio et Sous-titres (« fre +7 »,
    infobulle = toutes les langues, grisée/barrée si exclue de la sortie, « — » si aucune, Loader pendant l'analyse).
  - Zone d'état : progression d'encodage (%, ETA, barre, pause), analyse, extraction de sous-titres, signal d'alerte UNIQUE
    par priorité (pickStatusSignal) rendu en pastille « icône + mot court » (infobulle = détail), gain « ✓ -75.8% » + temps d'encodage, fichier ignoré (raison), StatusPill sinon.
  - Fonds : teinte d'alerte « source déjà HEVC/AV1 mais profil pas en copie » ; ligne en cours d'encodage (fond + liseré d'accent).

  INTERACTIONS
  - Clic / double-clic de ligne, menu contextuel : onrowclick / onrowdblclick / onrowcontextmenu.
  - Double-clic sur le nom = renommage inline (InlineRename), isolé du double-clic de ligne (stopPropagation, ignore les <button>).
  - Glisser-déposer : armement au pointerdown (canDrag = reorderable ∧ hors mode sélection ∧ ready|queued) → onarmdrag
    (RowDragController.arm) ; dragstart natif neutralisé ; états survol de dépôt / ligne déplacée.
  - data-file-path (scroll, drag, mesure de hauteur) sur l'élément role="option" ; tabindex mobile (`tabStop`) + isFocused (focus visible).
    Entrée : PAS de gestionnaire sur la ligne — Entrée = action d'état du fichier focalisé, portée par le raccourci
    configurable « file-encode » (ShortcutManager → FileTable.onStateShortcut) ; un « Entrée = clic » ici la doublerait.
  - Sélection (encodage ∨ état ∨ extraction), mode sélection, ligne non sélectionnable grisée : aria-selected + aria-disabled,
    AUCUNE case à cocher (sélection = fond + liseré) ; infobulle de ligne (« Ctrl+Clic pour sélectionner »…) ; user-select: none.

  ── Branchement (FileTable) ──
  - Le parent fournit role="listbox" + data-file-list ; ce composant rend un wrapper role="none" (porteur du container query)
    autour de l'élément role="option".
  - RowDragController : itemSelector "[data-file-path]". Mesure / défilement de FileTable : même sélecteur.
  - Hauteur : `--list-row-h` (repli `--row-h-done`, 56 px × échelle d'affichage), CONSTANTE quelle que soit la largeur :
    quand la ligne se rétrécit, les éléments secondaires disparaissent progressivement (container query « frow ») —
    d'abord la Taille (< 760 px), puis la pastille Sous-titres (< 640 px). Pas de saut de hauteur, pas de remesure.
    Les valeurs masquées restent dans l'inspecteur (en-tête, onglet Infos, Pistes).
-->
<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { Badge, Button } from "#components/base";
  import Num from "#components/Num.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { formatDuration } from "#lib/stores/naming";
  import { formatSize, formatTime } from "#lib/utils";
  import { effectiveLangs, activeLangs } from "#lib/fileTable/langs";
    import {
    detectionMarker, mediaKindBadge, pickStatusSignal, signalReplacesStatusText, langChips, removedByLabel, type StatusSignalKind,
  } from "#lib/fileTable/rowSignals";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { sublineSplit, langSummaryLabel, shortDuration, splitNameForEpisode, episodeFirstSegments, episodeTitleOf, resolutionCell, SUBLINE_SEP } from "#lib/fileTable/rowModel";
  import { getStatusLabel, getStatusTone, getCopyWarning, getCodecBadge, getSubExtractStatus } from "#lib/fileTable/statusView";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { fileFailure } from "#lib/stores/encoding/analysisError";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { formatQualityScoreExact } from "#lib/stores/encoding/qualityMetric";
  import StatusPill from "./StatusPill.svelte";
  import VerifyBadge from "#components/verify/VerifyBadge.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { sizeDeltaText, sizeGuardTooltip } from "#lib/stores/encoding/sizeGuard";
  import InlineRename from "./InlineRename.svelte";
  import RowThumb from "./RowThumb.svelte";
  import { queueLayout } from "#lib/stores/app/queueLayout.svelte";
  import { fileEditParts, fileEditTitle } from "#lib/stores/encoding/fileEdits";
  import { AlertTriangle, Check, CircleCheck, CircleX, Clock, Pencil, ShieldX, SlidersHorizontal, Gauge, Languages } from "@lucide/svelte";
  import { isStateSelectable } from "#lib/fileTable/selection";
  import { estimateTitle, formatGain } from "#lib/fileTable/outputEstimate";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";

  type Props = {
    file: AppFile;
    /** Fichier actuellement encodé (calculé une fois par le parent, pas par ligne). */
    isCurrentEncoding: boolean;
    /** Prêt mais déjà dans la file (après le fichier en cours). */
    isPending: boolean;
    isFocused: boolean;
    /** Seul élément de la liste atteint par Tab ; les flèches déplacent ensuite le focus. */
    tabStop?: boolean;
    /** Rang et total, annoncés par les lecteurs d'écran (la liste ne monte que les lignes visibles). */
    pos?: number;
    total?: number;
    /** Ligne survolée pendant un réordonnancement : bord où la ligne déplacée viendra se poser (trait d'insertion). */
    dropEdge: "before" | "after" | null;
    isBeingDragged: boolean;
    /** Aucun tri de colonne actif → le réordonnancement est possible. */
    reorderable: boolean;
    /** Renommage inline en cours sur cette ligne. */
    editing: boolean;
    /** File groupée par œuvre : le titre est dans l'en-tête du groupe, le nom affiché part de l'épisode. */
    workGrouped?: boolean;
    /** Titre dans les lignes › Épisode : titre d'épisode lu dans le nom source (une ligne : après le numéro ; deux lignes :
        en tête de la sous-ligne). */
    showEpisodeTitle?: boolean;
    /** Groupée par œuvre : le type (« Animé ») est déjà dans l'en-tête du groupe, la sous-ligne ne le répète pas
        (maquette L1-03 : « 1080p · H.264 · 23 min 40 s · MKV · AAC »). */
    kindInGroup?: boolean;
    /** Rang impair dans la file (lignes alternées) : calculé par le parent sur la liste entière, stable au défilement. */
    odd?: boolean;
    onrowclick: (e: MouseEvent, file: AppFile) => void;
    onrowdblclick: (e: MouseEvent, file: AppFile) => void;
    onrowcontextmenu: (e: MouseEvent, file: AppFile) => void;
    onarmdrag: (e: PointerEvent, path: string) => void;
    /** Clic sur l'état « Erreur » : détail de l'échec (maquette L1-08). Absent = état non cliquable. */
    onshowerror?: (e: MouseEvent, file: AppFile) => void;
    onstartrename: (file: AppFile) => void;
    oncommitrename: (value: string) => void;
    oncancelrename: () => void;
  };
  let {
    file, isCurrentEncoding, isPending, isFocused, tabStop = false, pos, total, dropEdge, isBeingDragged,
    reorderable, editing, workGrouped = false, showEpisodeTitle = false, kindInGroup = false, odd = false,
    onrowclick, onrowdblclick, onrowcontextmenu, onarmdrag, onshowerror,
    onstartrename, oncommitrename, oncancelrename,
  }: Props = $props();

  // ── État dérivé (lu depuis le store, seule cette ligne se réévalue) ──────────
  let editParts = $derived(
    fileEditParts(file, {
      langSelection: encoder.fileSelAudio.has(file.path) || encoder.fileSelSubs.has(file.path),
      trackEdits: encoder.trackEdits[file.path],
      streamOverrides:
        Object.keys(encoder.audioOverrides[file.path] ?? {}).length +
        Object.keys(encoder.subOverrides[file.path] ?? {}).length,
    }),
  );
  let copyWarn = $derived(getCopyWarning(file, encoder.fileSettings(file).videoMode, appearance.codecAlert, encoder.fileSettings(file).videoCodec));
  let codecBadge = $derived(getCodecBadge(file, encoder.fileSettings(file)));
  let presetCell = $derived(filePresetCell(encoder.filePresetState(file), "", null));
  let subStatus = $derived(getSubExtractStatus(file));
  /** Fichier prêt : sortie estimée (Taille « source → ≈ sortie », gain à la place de « Prêt » dans l'état). */
  let estimate = $derived(fileEstimates.forFile(file));
  let estimateTip = $derived(estimate ? estimateTitle(estimate) : "");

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

  // En attente dans le lot en cours : heure prévue (« vers 23:15 », même calcul que la frise du lot).
  let eta = $derived(isPending || file.status === "queued" ? batchRun.eta.get(file.path) : undefined);
  let statusLabel = $derived(eta !== undefined && !encoder.paused ? `vers ${clock(eta)}` : getStatusLabel(file.status, encoder.paused, isPending));
  let statusTone = $derived(getStatusTone(file.status, encoder.paused, isPending));
  /** Durée « 3 min 12 s » / « 1 h 05 min » (écriture de la maquette L1-05). */
  const longDur = (secs: number) => {
    const t = Math.max(0, Math.round(secs)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h > 0 ? `${h}\u00a0h ${String(m).padStart(2, "0")}\u00a0min` : m > 0 ? `${m}\u00a0min ${s}\u00a0s` : `${s}\u00a0s`;
  };
  // En attente dans le lot (maquette L1-05 : « En attente · ≈ 8 min ») : durée d'encodage prévue du fichier, lue dans
  // la frise du lot ; l'heure de début prévue reste dans l'infobulle.
  let waitBlock = $derived(isPending || file.status === "queued" ? batchRun.timeline?.blocks.find((b) => b.path === file.path) : undefined);
  let waitMin = $derived(waitBlock && waitBlock.startMs !== null && waitBlock.endMs !== null ? Math.max(1, Math.round((waitBlock.endMs - waitBlock.startMs) / 60_000)) : null);
  let failure = $derived(fileFailure(file));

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
      ? "Le réencodage n'a pas réduit la taille : la sortie a été supprimée et la source n'a pas été touchée. Changez la qualité (CQ) puis cliquez sur « Réessayer », ou désactivez le garde-fou dans Encodage › Vérification des encodages."
      : "Le fichier de sortie existe déjà : il n'est pas écrasé. Supprimez-le puis cliquez sur « Réessayer », ou choisissez Écraser / Numéroter dans Encodage › Sortie.";
    return `${file.skip_reason}\n${how}`;
  });

  // ── Type, ligne 2, nom ──────────────────────────────────────────────────────────────────────────
  let kind = $derived(mediaKindBadge(detectProfileKey(file)));
  let kindMarker = $derived(detectionMarker(file));
  // L'épisode n'est pas répété en ligne 2 quand le nom affiché le contient déjà (segment en gras).
  let nameHasEpisode = $derived(splitNameForEpisode(file.output_name, file.cleaned?.season_episode).some((seg) => seg.strong));
  let sub = $derived(sublineSplit(file, detectProfileKey(file), { omitEpisode: nameHasEpisode, fields: queueLayout.display.subline }));
  // Écriture de la maquette (affichage seul) : « 1080p » en minuscule, durée « 23 min 40 s » / « 1 h 05 min ».
  const displayRest = (t: string) => t
    .replace(/\b(\d{3,4})P\b/g, "$1p")
    .replace(/(\d+)h\u00a0(\d\d)m/, "$1\u00a0h $2\u00a0min")
    .replace(/(\d+)m\u00a0(\d\d)s/, (_m, mm: string, ss: string) => `${mm}\u00a0min ${Number(ss)}\u00a0s`);
  let subRest = $derived(displayRest(sub.rest));
  let subText = $derived(kindInGroup ? subRest : [sub.lead, subRest].filter(Boolean).join(SUBLINE_SEP));
  // Affichage de la file : miniature, colonnes facultatives (calculées seulement si elles sont affichées).
  let thumbKind = $derived(queueLayout.display.listThumb);
  let durationText = $derived(file.duration_secs > 0 ? displayRest(shortDuration(file.duration_secs)) : "—");
  let presetText = $derived.by(() => {
    if (!queueLayout.display.listCols.preset) return "";
    return presetCell.text || (encoder.allEncodePresets().find((p) => p.id === encoder.activePresetId)?.label ?? "—");
  });
  let kindTitle = $derived(kindMarker ? `${kind.title} — ${kindMarker.label}` : kind.title);
  // Source ≠ sortie : la liste montre le nom de SORTIE ; le nom source apparaît au survol, à la place de la ligne
  // de méta (même hauteur : la liste est virtualisée), et dans l'infobulle du nom.
  let sourceName = $derived(file.filename);
  let renamedOut = $derived(!!sourceName && sourceName !== file.output_name + file.output_ext);
  // Infobulle du nom : sortie / source ; en mode « une ligne », la ligne de détails masquée y est reprise.
  let nameTitle = $derived.by(() => {
    const named = renamedOut ? `Sortie : ${file.output_name + file.output_ext}\nSource : ${sourceName}` : file.output_name + file.output_ext;
    const base = epTitle ? `${named}\nÉpisode : ${epTitle}` : named;
    if (appearance.listLines !== "one" || !subText) return base;
    return `${base}\n${subText}${kindMarker ? ` — ${kindMarker.label}` : ""}`;
  });
  // Groupée par œuvre : nom à partir de l'épisode (le nom complet reste dans l'infobulle).
  let nameSegments = $derived.by(() => {
    const segs = splitNameForEpisode(file.output_name, file.cleaned?.season_episode);
    return workGrouped ? episodeFirstSegments(segs) : segs;
  });
  // Fin d'encodage vue en direct (« encoding » → « done » pendant que la ligne est affichée) : le résultat arrive en
  // fondu et la ligne prend une teinte de succès qui s'efface (app.css, .anim-done-*). Un fichier déjà terminé au
  // montage (chargement, défilement de la liste virtualisée) ne s'anime pas.
  let prevStatus: string | undefined;
  let justDone = $state(false);
  let doneTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const st = file.status;
    if (prevStatus === "encoding" && st === "done") {
      justDone = true;
      clearTimeout(doneTimer);
      doneTimer = setTimeout(() => (justDone = false), 1400);
    }
    prevStatus = st;
  });
  $effect(() => () => clearTimeout(doneTimer));
  // Titre d'épisode (option « Titre dans les lignes › Épisode ») : vide si le nom source n'en a pas → nom seul.
  let epTitle = $derived(showEpisodeTitle ? episodeTitleOf(file.filename, file.cleaned) : "");
  // Une ligne : « S01E03 Titre d'épisode · reste du nom » — on coupe les segments juste après le numéro d'épisode.
  let epSplit = $derived.by(() => {
    if (!epTitle || appearance.listLines !== "one") return null;
    const i = nameSegments.findIndex((seg) => seg.strong);
    if (i < 0) return null;
    return { head: nameSegments.slice(0, i + 1), rest: nameSegments.slice(i + 1).map((seg) => seg.text).join("").trim() };
  });
  let resolution = $derived(resolutionCell(file));

  // ── Langues (capacité 1 → « fre +N ») ───────────────────────────────
  let audioLangs = $derived(effectiveLangs(file, "audio", encoder.audioOverrides, encoder.subOverrides));
  let audioSel = $derived(encoder.audioSelFor(file));
  /** Règle de pistes qui fixe les langues de ce fichier (sans choix manuel) : signalée dans l'infobulle. */
  let trackRule = $derived(encoder.ruleSelFor(file));
  let hasAudioOverride = $derived(encoder.fileSelAudio.has(file.path));
  let audioActive = $derived(
    activeLangs(file, "audio", audioSel, encoder.audioOverrides[file.path], encoder.trackEdits[file.path]),
  );
  let audioBadge = $derived(
    langChips(audioLangs, {
      excluded: audioLangs.filter((l) => !audioActive.has(l)),
      removedBy: removedByLabel({ manual: hasAudioOverride || !!encoder.trackEdits[file.path], ruleIndex: trackRule.ruleIndex, ruled: !!trackRule.audio }),
      note: hasAudioOverride ? "pistes personnalisées" : trackRule.audio ? `règle de pistes ${trackRule.ruleIndex + 1}` : undefined,
      capacity: 1,
      noun: "audio",
    }),
  );

  let subLangs = $derived(effectiveLangs(file, "subtitle", encoder.audioOverrides, encoder.subOverrides));
  let subSel = $derived(encoder.subSelFor(file));
  let hasSubOverride = $derived(encoder.fileSelSubs.has(file.path));
  let subActive = $derived(
    activeLangs(file, "subtitle", subSel, encoder.subOverrides[file.path], encoder.trackEdits[file.path]),
  );
  let subBadge = $derived(
    langChips(subLangs, {
      excluded: subLangs.filter((l) => !subActive.has(l)),
      removedBy: removedByLabel({ manual: hasSubOverride || !!encoder.trackEdits[file.path], ruleIndex: trackRule.ruleIndex, ruled: !!trackRule.subs }),
      note: hasSubOverride ? "pistes personnalisées" : trackRule.subs ? `règle de pistes ${trackRule.ruleIndex + 1}` : undefined,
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
  <!-- svelte-ignore a11y_click_events_have_key_events -- équivalent clavier : Entrée = raccourci « file-encode » (ShortcutManager), voir l'en-tête ; style-allow -->
  <div
    class="frow group transition-colors
      {isCurrentEncoding ? 'is-encoding' : ''}
      {justDone ? 'anim-done-tint' : ''}
      {rowFlash.has(file.path) ? 'anim-row-hit' : ''}
      {isSelected ? 'is-selected' : ''}
      {inSelMode && isSelectable ? 'is-sel-mode' : ''}
      {!inSelMode ? 'is-clickable' : ''}
      {inSelMode && !isSelectable ? 'is-sel-disabled' : ''}
      {copyWarn?.tint ? 'is-copy-warn' : ''}
      {isFocused ? 'is-focused' : ''}
      {canDrag ? 'is-draggable' : ''}
      {dropEdge === 'before' ? 'is-drop-before' : dropEdge === 'after' ? 'is-drop-after' : ''}
      {isBeingDragged ? 'is-being-dragged' : ''}
      {odd ? 'is-odd' : ''}
      {thumbKind !== 'none' ? 'frow--thumb' : ''}"
    style:--p={isCurrentEncoding && encoder.progress ? Math.max(encoder.progress.percent, 0) : null}
    role="option"
    aria-selected={isSelected}
    aria-disabled={inSelMode && !isSelectable ? true : undefined}
    aria-posinset={pos}
    aria-setsize={total}
    tabindex={tabStop ? 0 : -1}
    data-file-path={file.path}
    onpointerdown={(e) => { if (canDrag) onarmdrag(e, file.path); }}
    ondragstart={(e) => e.preventDefault()}
    oncontextmenu={(e) => onrowcontextmenu(e, file)}
    onclick={(e) => onrowclick(e, file)}
    ondblclick={(e) => onrowdblclick(e, file)}
    title={rowTitle}
  >
    {#if thumbKind !== "none"}<RowThumb {file} kind={thumbKind} />{/if}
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
          <span class="truncate block file-name" title={nameTitle}>
            {#if isSelectable}
              <!-- Case de sélection : au survol hors sélection (un clic dessus entre en sélection, comme Ctrl+clic), sur
                   chaque ligne sélectionnable en sélection (cochée = sélectionnée ; vert = extraction seule). -->
              <span class={["sel-box", !inSelMode && "sel-box--idle", isEncodeSelected && "sel-box--on", !isEncodeSelected && isExtractSelected && "sel-box--extract"]} data-sel-box title={inSelMode ? undefined : "Sélectionner"} aria-hidden="true">
                {#if isSelected}<Check class="sel-box-ico" />{/if}
              </span>
            {:else}
              <span class="sel-box sel-box--slot" aria-hidden="true"></span>
            {/if}{#if epSplit}
              {#each epSplit.head as seg}{#if seg.strong}<strong class="ep">{seg.text}</strong>{:else}{seg.text}{/if}{/each}<span class="ep-title">{" " + epTitle}</span><span class="ep-rest">{SUBLINE_SEP}{epSplit.rest}{file.output_ext}</span>
            {:else}
              {#each nameSegments as seg}{#if seg.strong}<strong class="ep">{seg.text}</strong>{:else}{seg.text}{/if}{/each}<span class="ext">{file.output_ext}</span>
            {/if}
          </span>
          <!-- Point « modifié » : hors du span tronqué, il reste visible même si le nom est coupé. -->
          {#if editParts.length > 0}
            <span class="name-dot" role="img" aria-label={fileEditTitle(editParts)} title={fileEditTitle(editParts)}></span>
          {/if}
          {#if file.status === "done" && file.result?.verify}
            <span class="name-verify">
              <VerifyBadge report={file.result.verify} compact tabindex={tabStop ? 0 : -1} onopen={() => inspector.showVerification(file.path)} />
            </span>
          {/if}
        {/if}
      </div>
      {#if !editing && file.status === "analysing"}
        <!-- Analyse (maquette L1-07) : ce qui se passe, à la place de la méta encore inconnue. -->
        <div class="frow-sub">Lecture des pistes et détection de l'œuvre…</div>
      {:else if !editing && subText}
        <div class={["frow-sub", renamedOut && "frow-sub--src"]} title={kindMarker ? `${subText} — ${kindMarker.label}` : subText}>
          {#if renamedOut}<span class="sub-src" title="Nom du fichier source">← {sourceName}</span>{/if}
          <span class="sub-meta">{#if epTitle && !epSplit}<span class="sub-ep">{epTitle}</span>{SUBLINE_SEP}{/if}{#if kindInGroup}{subRest}{:else}{#if sub.lead}<span title={kindTitle}>{sub.lead}{#if kindMarker}<span class="kind-marker" role="img" aria-label={kindMarker.label}>{#if kindMarker.icon === "confirmed"}<Check class="kind-ico" aria-hidden="true" />{:else if kindMarker.icon === "edited"}<Pencil class="kind-ico" aria-hidden="true" />{:else}<span class="kind-q" aria-hidden="true">?</span>{/if}</span>{/if}</span>{/if}{#if subRest}{#if sub.lead}{SUBLINE_SEP}{/if}{subRest}{/if}{/if}</span>
        </div>
      {/if}
    </div>

    <!-- Droite : Résolution (une ligne) · Taille · Audio · Sous-titres · état (progression / signal / statut). -->
    <div class="frow-side">
      <span class="frow-res">{resolution}</span>
      <span class="frow-dur">{durationText}</span>
      <span class="frow-preset" title={presetCell.title}>{presetText}</span>
      <span class="frow-size">
        {#if file.status === "done" && file.result && file.result.encoded_mb > 0}
          <span class="size-pair" title={`Source : ${formatSize(file.result.original_mb)} → sortie : ${formatSize(file.result.encoded_mb)}`}>
            <span class="size-from">{formatSize(file.result.original_mb, 0)}</span>
            <span class="size-arrow" aria-hidden="true">→</span>
            <span class="size-to">{formatSize(file.result.encoded_mb, 0)}</span>
          </span>
        {:else if estimate?.kind === "encode"}
          <span class="size-pair" title={estimateTip}>
            <span class="size-src">{formatSize(estimate.sourceMb, 0)}</span>
            <span class="size-arrow" aria-hidden="true">→</span>
            <span class="size-to"><span class="sr-only">sortie estimée </span>≈&nbsp;{formatSize(estimate.expectedMb, 0)}</span>
          </span>
        {:else}
          {file.size_mb > 0 ? formatSize(file.size_mb, 0) : "—"}
        {/if}
      </span>

      <span class="frow-lang">
        {#if file.status === "analysing"}
          <span class="lang-none" aria-label="Audio : analyse en cours">—</span>
        {:else}
          {@render langPill(audioBadge, "Audio")}
        {/if}
      </span>

      <span class="frow-lang frow-lang--subs">
        {#if file.status === "analysing"}
          <span class="lang-none" aria-label="Sous-titres : analyse en cours">—</span>
        {:else}
          {@render langPill(subBadge, "Sous-titres")}
        {/if}
      </span>

      <!-- État : cascade de statut. -->
      <div class="frow-status">
        {#if isCurrentEncoding && encoder.progress}
          {@const pg = encoder.progress!}
          <div class="status-cell"><div class="status-stack">
            <!-- Pourcentage à gauche, temps restant (ou « En pause ») calé à droite, barre pleine colonne dessous. -->
            <span class="status-split">
              <!-- Maquette L1-05 / L1-06 : « 64 % » en gras, sans pastille ; « 3 min 12 s » ou « En pause » à droite. -->
              <span class="status-pct"><span class="sr-only">{statusLabel} </span><Num value={Math.round(pg.percent)} suffix=" %" /></span>
              {#if encoder.paused}
                <span class="status-gain">En pause</span>
              {:else if pg.speed > 0 && pg.remaining_file > 0}
                <span class="status-gain status-eta" title={`Temps restant : ${formatTime(pg.remaining_file)}`}><span class="sr-only">temps restant </span>{longDur(pg.remaining_file)}</span>
              {/if}
            </span>
            <div class="prog-bar-wrap">
              <div class="prog-bar-fill progress-fill" style:transform="scaleX({Math.max(pg.percent, 4) / 100})"></div>
            </div>
          </div></div>
        {:else if file.status === "analysing"}
          <!-- Anneau neutre + « Analyse… » (maquette L1-07) : une activité de fond, pas un état à surveiller. -->
          <span class="status-chip status-chip--muted"><Loader size={12} stroke={2} speed={1.4} color="var(--color-subtext)" />Analyse…</span>
        {:else if file.sub_extract_status === "paused"}
          <StatusPill tone="muted" paused>Extraction en pause</StatusPill>
        {:else if file.sub_extract_status === "extracting"}
          <StatusPill tone="accent" spinner="ring" spinnerSpeed={0.9}>Extraction…</StatusPill>
        {:else if shownSignal && shownSignal.kind === "error" && onshowerror}
          <!-- Erreur (maquette L1-08) : « ⊗ Erreur » cliquable, ouvre le détail de l'échec. -->
          <Button variant="ghost" size="sm" tabindex={tabStop ? 0 : -1} class="status-err-btn status-chip status-chip--danger"
            title={`${signalTip}\nCliquer pour le détail`} aria-haspopup="dialog"
            onclick={(e) => { e.stopPropagation(); onshowerror(e, file); }}
            ondblclick={(e) => e.stopPropagation()}>
            <CircleX class="ico-sm status-glyph shrink-0" aria-hidden="true" />{shownSignal.label}
          </Button>
        {:else if shownSignal}
          {@const SignalIcon = SIGNAL_ICON[shownSignal.kind]}
          <!-- Icône + mot court : l'info reste lisible sans survol ; le détail est dans l'infobulle / le nom accessible. -->
          <span
            class="status-chip status-signal status-chip--{shownSignal.tone === 'danger' ? 'danger' : 'warn'}"
            role="img"
            aria-label={shownSignal.label + " — " + shownSignal.message.split("\n")[0]}
            title={signalTip}
          >
            <SignalIcon class="ico-sm status-glyph shrink-0" aria-hidden="true" />
            <span class="status-signal-label" aria-hidden="true">{shownSignal.label}</span>
          </span>
        {:else if file.status === "done" && file.result}
          {@const gain = sizeDeltaText(file.result.original_mb, file.result.encoded_mb)}
          <div class="status-cell">
            <!-- « Terminé » en vert à gauche, gain obtenu calé à droite ; temps d'encodage dans l'infobulle. -->
            <span class={["status-inline", "status-split", justDone && "anim-done-in"]} title={doneTip}>
              <StatusPill tone="success">{statusLabel}</StatusPill>
              {#if gain !== "—"}<span class="status-gain"><span class="sr-only">gain </span>{gain}</span>{/if}
            </span>
          </div>
        {:else}
          <span class={["status-inline", file.status === "ready" && !isPending && estimate?.kind === "encode" && "status-split"]} title={skipTip || (file.status === "ready" && !isPending && estimateTip) || undefined}>
            {#if file.status === "ready" && !isPending && estimate?.kind === "encode"}
              <!-- Prêt, avec estimation : « Prêt » en texte neutre, gain attendu calé à droite de la colonne (comme
                   « En attente · ≈ 8 min » ou « Terminé · −55 % »). -->
              <StatusPill tone={statusTone} soft glyph={false}>{statusLabel}</StatusPill>
              <span class="status-gain"><span class="sr-only">gain estimé </span>≈&nbsp;{formatGain(estimate.gainPct)}</span>
            {:else if file.status === "ready" && !isPending}
              <!-- État nominal : pastille neutre « Prêt » (soft), pas colorée : un état normal en masse ne doit pas crier. -->
              <StatusPill tone={statusTone} soft>{statusLabel}{#if estimate?.kind === "copy"}<span>· copie</span>{:else if estimate?.kind === "lowGain"}<span>· gain faible</span>{/if}</StatusPill>
            {:else}
              {#if isPending || file.status === "queued"}
                <!-- En attente (maquette L1-05) : horloge + « En attente », durée prévue calée à droite. -->
                <span class="status-split" title={eta !== undefined ? `Début prévu vers ${clock(eta)}` : undefined}>
                  <span class="status-chip status-chip--muted"><Clock class="ico-sm status-glyph shrink-0" aria-hidden="true" />En attente</span>
                  {#if waitMin !== null}<span class="status-gain"><span class="sr-only">durée prévue </span>≈&nbsp;{waitMin}&nbsp;min</span>{/if}
                </span>
              {:else}
                <StatusPill tone={statusTone}>{statusLabel}</StatusPill>
              {/if}
            {/if}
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
  /* ── Hauteur fixe, identique à toutes les largeurs ──
     `--list-row-h` (surchargeable) ; repli sur `--row-h-done` (56 px × échelle d'affichage). Quand la ligne se
     rétrécit, on masque progressivement le secondaire au lieu de passer sur deux lignes (pas de saut de hauteur) :
     la Taille d'abord, puis la pastille Sous-titres. Le nom, l'Audio et l'état restent toujours visibles. */
  .frow-wrap {
    --frow-h: var(--list-row-h, var(--row-h-done, 56px));
    --rthumb-h: calc(var(--frow-h) - 2 * var(--sp-3));  /* miniature : hauteur de ligne moins une marge (mêmes calculs dans ColumnHeader) */
    container-type: inline-size;
    container-name: frow;
    display: block;
  }
  /* Requêtes de conteneur (Taille < 760 px, Sous-titres < 640 px) : APRÈS les règles de base des cellules, voir
     plus bas ; placées avant, `.frow-lang { display: inline-flex }` les annulait et décalait les colonnes. */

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
    border-left: 2px solid var(--frow-bar);  /* même largeur que --sh-row-bar */
    border-bottom: 1px solid var(--row-line);
    background-image:
      linear-gradient(var(--frow-state), var(--frow-state)),
      linear-gradient(var(--hit-tint), var(--hit-tint)),
      linear-gradient(var(--done-tint), var(--done-tint)),
      linear-gradient(var(--frow-base), var(--frow-base));
    /* Empêche la sélection de texte au Shift+clic / double-clic */
    user-select: none;
  }

  /* Miniature (Affichage de la file) : une colonne de plus à gauche, sans changer la hauteur de ligne. */
  .frow.frow--thumb { grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "thumb main side"; column-gap: var(--sp-5); }
  /* Lignes alternées : teinte de base très légère une ligne sur deux (sous le survol, la sélection et les alertes). */
  :global(html[data-qd~="zebra"]) .frow.is-odd:not(.is-encoding, .is-copy-warn) { --frow-base: var(--row-zebra); }
  /* Progression « ligne remplie » : la ligne en cours se remplit de gauche à droite (la petite barre disparaît). */
  :global(html[data-qd~="prog-fill"]) .frow.is-encoding {
    background-image:
      linear-gradient(var(--frow-state), var(--frow-state)),
      linear-gradient(90deg, var(--row-progress) calc(var(--p, 0) * 1%), transparent 0),
      linear-gradient(var(--hit-tint), var(--hit-tint)),
      linear-gradient(var(--done-tint), var(--done-tint)),
      linear-gradient(var(--frow-base), var(--frow-base));
  }
  :global(html[data-qd~="prog-fill"]) .frow.is-encoding .prog-bar-wrap { display: none; }

  /* ── États (priorité croissante : survol < en cours < sélection < focus < alerte copie pour le liseré) ── */
  .frow.is-clickable:hover { --frow-state: var(--row-hover); }
  .frow.is-sel-mode:hover { --frow-state: var(--row-hover); }
  /* Appui (avant le clic qui sélectionne) : un cran au-dessus du survol. Sans effet sur une ligne déjà sélectionnée. */
  .frow.is-clickable:active:not(.is-selected, .is-focused),
  .frow.is-sel-mode:active:not(.is-selected, .is-focused) { --frow-state: var(--row-pressed); }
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
  /* Trait d'insertion de 2 px (Explorateur, VS Code) sur le bord où la ligne déplacée viendra se poser, au lieu d'un
     contour en pointillés sur la ligne cible. Ombre intérieure : aucun décalage de mise en page. */
  .frow.is-drop-before { box-shadow: var(--sh-drop-before); }
  .frow.is-drop-after { box-shadow: var(--sh-drop-after); }
  /* Ligne déplacée : reste lisible (pas de fondu), marquée comme la sélection. */
  .frow.is-being-dragged { --frow-state: var(--row-selected); }

  /* ── Gauche : nom + méta ── */
  .frow-main { grid-area: main; display: flex; flex-direction: column; justify-content: center; gap: 1px; min-width: 0; }
  .frow-name-line { display: flex; align-items: center; gap: var(--sp-2); width: 100%; min-width: 0; }
  .frow-name-line > span.truncate { flex: 0 1 auto; min-width: 0; }
  .file-name { color: var(--color-text); font-size: var(--fs-md); }
  /* Numéro d'épisode : même graisse que le nom (maquette L1-03). */
  .ep { font-weight: inherit; }
  .ext { color: var(--color-subtext); }
  /* Titre d'épisode : une ligne → après le numéro, le reste du nom passe en secondaire ; deux lignes → tête de sous-ligne. */
  .ep-title { color: var(--color-text); }
  .ep-rest { color: var(--color-subtext); }
  .sub-ep { color: var(--color-text); }
  .frow-sub {
    padding-left: var(--sel-gutter);  /* aligné sur le nom, décalé de la case de sélection */
    font-size: var(--fs-xs); line-height: 1.3; color: var(--color-subtext);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  /* Source ≠ sortie : les deux textes se superposent dans la même cellule ; le survol (ou le focus clavier) montre la source. */
  .frow-sub--src { display: grid; }
  .frow-sub--src > span { grid-area: 1 / 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .sub-src { opacity: 0; color: var(--color-text); }
  .frow:hover .frow-sub--src .sub-src,
  .frow:focus-visible .frow-sub--src .sub-src { opacity: 1; }
  .frow:hover .frow-sub--src .sub-meta,
  .frow:focus-visible .frow-sub--src .sub-meta { opacity: 0; }
  .name-verify { flex: 0 0 auto; display: inline-flex; }
  /* Point « modifié » : disque de 4 px (accent) dans une zone de survol de 12 px pour l'infobulle. */
  .name-dot {
    flex: 0 0 auto; box-sizing: content-box; width: 4px; height: 4px; padding: 4px;
    border-radius: 50%; background: var(--color-accent); background-clip: content-box; cursor: help;
  }
  /* Point coloré indiquant le type de sélection */
  .sel-box {
    display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
    width: 14px; height: 14px; margin-right: var(--sp-3); vertical-align: middle; box-sizing: border-box;
    border: 1px solid var(--color-control-stroke); border-radius: 3px; color: var(--color-on-accent);
  }
  .sel-box :global(.sel-box-ico) { width: 10px; height: 10px; }
  /* Hors sélection : la case garde sa place (noms alignés) et n'apparaît qu'au survol ou au focus clavier de la ligne. */
  .sel-box--idle, .sel-box--slot { visibility: hidden; }
  .frow:hover .sel-box--idle, .frow:focus-visible .sel-box--idle { visibility: visible; }
  .sel-box--idle:hover { border-color: var(--color-accent); }
  .sel-box--on { background: var(--color-accent-fill); border-color: var(--color-accent-fill); }
  .sel-box--extract { background: var(--color-success); border-color: var(--color-success); }
  @media (forced-colors: active) {
    .sel-box { border-color: ButtonText; }
    .sel-box--on, .sel-box--extract { background: Highlight; border-color: Highlight; color: HighlightText; }
  }
  /* Marqueur de source du type (✓ base · ✎ corrigé · ? non vérifié) : icônes Lucide (« ? » = texte), sans police système. */
  .kind-marker { display: inline-flex; align-items: center; vertical-align: -1px; margin-left: 0.3em; }
  .kind-marker :global(.kind-ico) { width: 10px; height: 10px; flex: none; }
  .kind-q { font-size: 0.95em; font-weight: 700; line-height: 1; }

  /* ── Droite : pastilles + état ── */
  .frow-side { grid-area: side; display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-6); min-width: 0; }
  .frow-size { min-width: var(--col-size); text-align: right; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-text); }
  /* Résolution : colonne du mode « une ligne » seulement (en deux lignes, elle est déjà dans la sous-ligne). */
  .frow-res { display: none; width: var(--col-res); flex: none; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  :global(html.list-one-line) .frow-res { display: block; }
  /* Colonnes facultatives (Affichage de la file) : Durée et Préréglage masquées par défaut. */
  .frow-dur { display: none; width: var(--col-dur); flex: none; text-align: right; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .frow-preset { display: none; width: var(--col-preset); flex: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-text); }
  :global(html[data-qd~="col-duration-on"]) .frow-dur { display: block; }
  :global(html[data-qd~="col-preset-on"]) .frow-preset { display: block; }
  :global(html[data-qd~="col-res-off"]) .frow-res { display: none; }
  .frow-lang { display: inline-flex; align-items: center; gap: var(--sp-2); min-width: var(--col-lang); white-space: nowrap; }
  /* Masquage progressif, aux mêmes largeurs que l'en-tête (ColumnHeader). Un conteneur ne peut pas restyler sa propre
     boîte : les requêtes agissent sur des descendants. Doit rester APRÈS les règles de base ci-dessus (même spécificité). */
  @container frow (width < 760px) {
    .frow-size { display: none; }
  }
  @container frow (width < 640px) {
    .frow-lang--subs { display: none; }
  }
  /* Colonnes masquées par l'utilisateur : après les règles de base (même spécificité, l'ordre décide). */
  :global(html[data-qd~="col-size-off"]) .frow-size,
  :global(html[data-qd~="col-audio-off"]) .frow-lang:not(.frow-lang--subs),
  :global(html[data-qd~="col-subs-off"]) .frow-lang--subs { display: none; }
  /* Langue retirée de la sortie : barrée ET atténuée (le trait seul se voyait mal à 12 px). */
  .frow-lang :global(.lang-chip--excluded) { text-decoration: line-through; color: var(--color-subtext2); }
  .lang-none { color: var(--color-subtext); }
  /* Langues en texte simple (maquette L1-03 : « jpn », « fre +2 ») : la pastille perd fond, cadre et graisse. */
  .frow-lang :global(.badge) { padding: 0; border: 0; background: none; font-size: var(--fs-xs); font-weight: 400; color: var(--color-text); }
  .frow-lang :global(.badge.lang-chip--excluded) { color: var(--color-subtext2); }
  /* Contraste ≥ 4.5:1 : --color-subtext2 tombe à ~4:1 sur une ligne survolée / sélectionnée / en alerte (thème par défaut),
     donc le texte atténué de la ligne utilise --color-subtext. Valable aussi pour les pastilles « muted » posées dans la ligne. */
  .frow :global(.status-chip--muted), .frow :global(.badge--muted) { color: var(--color-subtext); }
  /* Taille d'un fichier terminé, sur une ligne : « source barrée → sortie ». La sortie en texte normal : le gain (vert)
     est déjà dit par la colonne État, une seule fois. */
  .size-pair { display: inline-flex; align-items: baseline; gap: var(--sp-2); }
  .size-to { color: var(--color-text); font-weight: 400; }
  /* Terminé (maquette L1-05) : « 1,35 Go → 607 Mo », source non barrée. */
  .size-from { color: var(--color-text); }
  .size-arrow { color: var(--color-text); }
  /* Avant encodage : la source n'est pas barrée (rien n'est encore fait), la sortie estimée porte « ≈ ». */
  .size-src { color: var(--color-text); }

  /* ── Mode « une ligne » (Paramètres › Apparence › Lignes de la liste) : 32 px, le nom seul. La hauteur vient de
     `--row-h-done` (appearanceModel) ; ici on retire seulement ce qui ne tient plus : ligne de détails et taille source. ── */
  :global(html.list-one-line) .frow-sub { display: none; }
  :global(html.list-one-line) .status-stack { flex-direction: row; gap: var(--sp-3); }
  :global(html.list-one-line) .prog-bar-wrap { width: 56px; }

  /* ── État (reprise de la colonne Statut) ── */
  /* Badge centré dans sa colonne (largeur fixe : les lignes restent alignées) et rapproché de la pastille Sous-titres :
     le gap de .frow-side est ramené à --sp-3. Même rendu en mode étroit : le badge suit les pastilles, pas le bord droit. */
  /* Colonne État alignée à gauche : les états se lisent verticalement, comme une colonne de tableau. */
  .frow-status { display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-3); min-width: var(--col-state); max-width: var(--col-state); white-space: nowrap; overflow: hidden; }
  .status-signal { max-width: 100%; min-width: 0; cursor: help; }
  /* État « Erreur » cliquable : garde l'allure de la pastille, voile au survol seulement. */
  .frow-status :global(.btn.status-err-btn) { height: auto; min-height: 0; padding: 0 var(--sp-1); margin-left: calc(-1 * var(--sp-1)); border: 0; gap: var(--sp-2); font-weight: 400; }
  .status-signal-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status-stack { display: flex; flex-direction: column; align-items: stretch; gap: 3px; flex: 1 1 0; min-width: 0; }
  .status-inline { display: inline-flex; flex-wrap: nowrap; align-items: center; justify-content: flex-start; gap: var(--sp-3); max-width: 100%; }
  /* container-type: inline-size annule la largeur intrinsèque : sans flex:1 la cellule faisait 0 px et la pastille
     (encodage / terminé) débordait à droite, hors de la ligne. */
  .status-cell { container-type: inline-size; flex: 1 1 0; min-width: 0; display: flex; justify-content: flex-start; }
  @container (max-width: 80px) {
    .status-cell :global(.status-glyph) { display: none; }
  }
  /* État en deux temps (Prêt · ≈ −55 %, Terminé · −55 %, 64 % · 3 min) : le mot à gauche, le chiffre calé au bord droit
     de la colonne. La cellule prend toute la colonne. */
  .status-split { display: flex; align-items: center; gap: var(--sp-3); flex: 1 1 0; width: 100%; min-width: 0; }
  .status-gain { margin-left: auto; flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .status-pct { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  @container (max-width: 90px) { .status-eta { display: none; } }
  /* Barre de progression plate : 4 px, piste neutre, remplissage d'accent uni (pas de dégradé). */
  .prog-bar-wrap { width: 100%; height: 4px; border-radius: var(--radius-full); background: var(--color-track); overflow: hidden; }
  /* Remplissage : .progress-fill (scaleX, app.css) ; plancher de 4 % dans la valeur (≈ 4 px sur 96 px). */
  .prog-bar-fill { background: var(--color-accent-fill); }
</style>
