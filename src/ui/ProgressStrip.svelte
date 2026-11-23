<!--
  ProgressStrip — barre de rendu du bas (--statusbar-h, 56 px), toujours visible (direction « Studio »).
  Trois zones : les COMMANDES à gauche (Lancer = seule action en accent), le LOT au centre (ligne de texte +
  barre segmentée, un segment par fichier coloré par état, voir BatchSegments), un BLOC CHIFFRÉ à droite
  (restant / durée estimée / durée) suivi des boutons contextuels, des alertes, des erreurs et de Logs.

    [▶ Lancer 31 fichiers] │ ● 3/31 · 12 %  nom.mkv            1,8x │ Restant │ ⚠ 1 │ Logs
                           │ ▮▮▮▯▯▯▯▯▯▯▯▯▯▯▯▯▯▮▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯ │  1 h 12 │

  Règle « un propriétaire par info » :
    · % et temps restant du FICHIER → ligne du tableau + inspecteur ;
    · avancement du LOT (n/N, %, reste, vitesse) → ici (la pastille de la barre du haut a disparu) ;
    · erreurs → UNE seule pastille, liste des fichiers au clic ;
    · réglages d'encodage → UN segment « préréglage » (détail vidéo / audio / conteneur en infobulle) ;
    · résultat du lot → une ligne + « Synthèse » (vérification et qualité y sont) ;
    · fichier focalisé (au repos) → ligne technique « conteneur · codec résolution · durée » ;
    · journal → bouton Logs (ex-barre du haut), badge d'erreurs / avertissements.
  Les commandes (Lancer, Pause, Annuler, Suivant, Réessayer) sont ici, tout à gauche.
-->
<script lang="ts">
  import BatchSegments from "#components/BatchSegments.svelte";
  import BatchTimeline from "#components/encoding/BatchTimeline.svelte";
  import { segmentKind } from "#lib/stores/encoding/batchSegments";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { encodeBlockReason } from "#lib/stores/encoding/encodeGate";
    import Num from "#components/Num.svelte";
  import DockAlerts from "#components/DockAlerts.svelte";
  import { motionMs, motionReduced } from "#lib/motion";
  import LogsButton from "#components/LogsButton.svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { autoAssignEntries, buildPresetMenuItems, presetButtonLabel, type AssignMode } from "#lib/stores/app/presetsMenuModel";
  import { presetIconByKey as iconOf } from "#lib/stores/encoding/presetIcons";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { shortcutLabel, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { formatTime, formatSize, gainPct } from "#lib/utils";
  import { donePaths } from "#lib/fileTable/doneFiles";
  import { shortErrorReason } from "#lib/stores/encoding/errorReason";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { batchDetail, batchDetailHeading } from "#lib/stores/encoding/batchDetail";
  import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { useBatchEstimate } from "#lib/stores/encoding/useBatchEstimate.svelte";
  import {
    aggregateFiles,
    computeExtractPercent,
    computeTotalPercent,
    estimateBatchGain,
    findByProgressName,
    isSelectionActive,
    isSpeedKnown,
    outputName,
    presetLabel,
    selectActiveFiles,
    summarize,
    videoSummary,
    audioSummary,
  } from "#lib/stores/encoding/progressView";
  import {
    Pause,
    Play,
    RotateCcw,
    SkipForward,
    X,
    CircleCheck,
    ListChecks,
    ListX,
    PanelRightOpen,
    PauseCircle,
    TriangleAlert,
    XCircle,
    Zap,
    ClipboardList,
    FolderOutput,
  } from "@lucide/svelte";
  import { windows } from "#lib/stores/app/windows.svelte";

  let { onOpenEncoding }: { onOpenEncoding?: () => void } = $props();

  // ── Destination du lot (repos) : à côté de « Lancer », pour savoir où iront les fichiers sans chercher ──
  // Rangement automatique actif : les fichiers encodés sont ensuite déplacés sous sa racine (règles par type) ; c'est
  // donc elle qu'on montre, la sortie n'est plus qu'un dossier de passage (et de repli).
  const outDir = $derived(encoder.outputDir || "");
  // Racines : la globale et celles propres à chaque type actif (une racine de type vide = la globale).
  const lib = $derived(encoder.librarySort);
  const libRoots = $derived.by(() => {
    if (!lib.enabled) return [] as string[];
    const rules = [lib.movie, lib.series, lib.anime, lib.animation_movie, lib.animation_series, ...(lib.custom_types ?? [])];
    const roots = rules.filter((r) => r.enabled).map((r) => (r.root || lib.root || "").trim());
    return [...new Set(roots.filter(Boolean))];
  });
  const lastSeg = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
  const outName = $derived(
    lib.enabled
      ? `Rangement auto${libRoots.length === 1 ? ` · ${lastSeg(libRoots[0])}` : libRoots.length > 1 ? ` · ${libRoots.length} dossiers` : ""}`
      : outDir ? lastSeg(outDir) : "à côté des sources",
  );
  const destLine = $derived(
    lib.enabled
      ? `Rangement automatique dans : ${libRoots.length ? libRoots.join(", ") : "aucun dossier réglé"}`
      : `Sortie : ${outDir || "à côté de chaque source"}`,
  );
  const outTitle = $derived(
    lib.enabled
      ? `${destLine} (dossier selon le type : série, film…)\nEncodé d'abord dans : ${outDir || "le dossier de chaque source"} (y reste si le rangement est impossible)\nModifier dans Encodage › Rangement`
      : `${destLine}\nModifier dans Encodage › Sortie`,
  );
  const outWindow = $derived(lib.enabled ? "settings-library" : "settings-paths");

  /** « −74.2% » si le lot a réduit la taille, « +5.0% » s'il l'a augmentée, « -- » si inconnu. */
  function signedGain(before: number, after: number): string {
    const g = gainPct(before, after);
    if (g === "--") return g;
    return g.startsWith("-") ? `+${g.slice(1)}` : `−${g}`;
  }

  type Mode = "review" | "encoding" | "extracting" | "summary" | "idle";

  // Revue avant encodage ouverte : le lot attend sa confirmation (rien n'a démarré, pas de pause possible).
  /** Changement d'état de la barre (lancement, fin, revue…) : la ligne de texte arrive en fondu + 4 px (200 ms × vitesse ;
   *  fondu seul en « Réduit », rien en « Aucun »). Pas joué à l'ouverture de l'app (intro Svelte). */
  function stripIn(_node: Element) {
    const lift = !motionReduced();
    return {
      duration: motionMs(200),
      easing: (t: number) => 1 - Math.pow(1 - t, 3),
      css: (t: number, u: number) => `opacity: ${t};${lift ? ` transform: translateY(${u * 4}px);` : ""}`,
    };
  }

  let mode = $derived<Mode>(
    startRecapUi.current ? "review"
    : encoder.encoding ? "encoding"
    : encoder.extractingSubs ? "extracting"
    : encoder.summary ? "summary"
    : "idle",
  );

  let p = $derived(encoder.progress);
  let sp = $derived(encoder.subExtractProgress);
  let s = $derived(encoder.summary);
  let paused = $derived(encoder.paused);
  let extractPaused = $derived(encoder.extractPaused);
  let isPaused = $derived((mode === "encoding" && paused) || (mode === "extracting" && extractPaused));

  let sel = $derived({
    encodeMode: encoder.encodeSelectionMode,
    encodeSelected: encoder.selectedForEncoding,
    extractMode: encoder.extractSelectionMode,
    extractSelected: encoder.selectedForExtraction,
  });
  let activeFiles = $derived(selectActiveFiles(encoder.files, sel));
  let selectionActive = $derived(isSelectionActive(sel));
  let agg = $derived(aggregateFiles(activeFiles));
  // Au repos, une barre où tout est « en attente » n'est qu'une piste vide sur toute la largeur : on ne l'affiche
  // que si elle dit quelque chose (au moins un fichier terminé, en erreur ou interrompu). Affichage seul.
  let segmentsInformative = $derived(mode !== "idle" || activeFiles.some((f) => segmentKind(f.status) !== "wait"));

  let speedKnown = $derived(isSpeedKnown(p));
  let totalPercent = $derived(computeTotalPercent(p));
  let extractPercent = $derived(computeExtractPercent(sp));
  let batchGain = $derived(estimateBatchGain(activeFiles));

  let currentFile = $derived(p ? findByProgressName(encoder.files, p.file_name) : null);
  let spFile = $derived(sp ? findByProgressName(encoder.files, sp.file_name) : null);

  let view = $derived(s ? summarize(s) : null);
  let doneCount = $derived(donePaths(encoder.files).length);

  // Estimation durée / taille de sortie (repos uniquement : elle s'efface pendant un encodage).
  const estimate = useBatchEstimate(() => activeFiles);
  let est = $derived(estimate.view);

  // ── Filet de progression (2 px, bord supérieur) : le LOT, pas le fichier ──
  let linePct = $derived.by(() => {
    if (mode === "encoding") return p ? Math.min(100, p.file_total > 1 ? totalPercent : p.percent) : 0;
    if (mode === "extracting") return extractPercent;
    if (mode === "summary") return 100;
    return 0;
  });
  let lineLabel = $derived(
    mode === "extracting" ? "Progression de l'extraction"
    : mode === "summary" ? "Lot terminé"
    : "Progression du lot",
  );

  // ── Reste du lot : le total s'il est connu, sinon celui du fichier ──────
  let remaining = $derived.by(() => {
    if (!p || !speedKnown) return "—";
    return formatTime(p.remaining_total > 0 ? p.remaining_total : p.remaining_file);
  });

  // ── Bloc chiffré (droite) : UN chiffre clé selon l'état ─────────────────
  let figure = $derived.by<{ label: string; value: string; title: string } | null>(() => {
    if (mode === "encoding") return p ? { label: "Restant", value: remaining, title: "Temps restant pour toute la file" } : null;
    if (mode === "summary" && s) return { label: "Durée", value: formatTime(s.total_secs), title: "Durée totale du lot" };
    if (mode === "idle" && est?.timeLabel) return { label: "Durée estimée", value: est.timeLabel, title: est.timeTitle ?? "" };
    return null;
  });

  // ── Segment « préréglage » (repos) ──────────────────────────────────────
  // Fichiers dont le préréglage a été choisi à la main (ceux des règles n'en font pas partie).
  let ownPresetCount = $derived(activeFiles.filter((f) => f.status === "ready" && f.preset_id && !f.preset_auto).length);
  let readyCount = $derived(activeFiles.filter((f) => f.status === "ready").length);
  // Au repos, « Prêt » ne doit pas s'afficher quand « Lancer » est indisponible : on dit pourquoi.
  let blockReason = $derived(
    encodeBlockReason({
      encoding: encoder.encoding,
      analysing: encoder.analysis.active || encoder.files.some((f) => f.status === "analysing"),
      fileCount: encoder.files.length,
      readyCount: encoder.files.filter((f) => f.status === "ready").length,
      allDone: encoder.files.length > 0 && encoder.files.every((f) => f.status === "done"),
    }),
  );
  let activePresetIcon = $derived(
    presetIconByKey(encoder.allEncodePresets().find((x) => x.id === encoder.activePresetId)?.icon),
  );
  let PresetIcon = $derived(activePresetIcon?.component ?? Zap);
  const presetMenuItems = $derived(
    buildPresetMenuItems(encoder.allEncodePresets(), encoder.activePresetId, shortcutLabel("cycle-preset")),
  );
  // Mode « un seul préréglage » : le préréglage global ; mode règles : « Règles · sinon X » (X = préréglage de « Sinon »).
  let fallbackPresetLabel = $derived(
    encoder.autoFallbackPresetId ? (encoder.allEncodePresets().find((p) => p.id === encoder.autoFallbackPresetId)?.label ?? null) : null,
  );
  let presetBase = $derived(presetButtonLabel(encoder.assignMode, presetMenuItems, fallbackPresetLabel));
  // Libellé complet (infobulle, lecteur d'écran) ; le bouton affiche la version courte, qui tient dans la barre.
  let presetVal = $derived(
    presetBase + (ownPresetCount > 0 ? ` · ${ownPresetCount} fichier${ownPresetCount > 1 ? "s" : ""} avec préréglage choisi à la main` : ""),
  );
  let presetShort = $derived(
    presetBase + (ownPresetCount > 0 ? ` · ${ownPresetCount} à la main` : ""),
  );
  // Détail complet dans l'infobulle (vidéo / audio / conteneur dépendent du preset de CHAQUE fichier en mode auto).
  let settingsLines = $derived([
    `Préréglage : ${presetVal}`,
    ...(encoder.assignMode !== "none"
      ? []
      : [
          `Vidéo : ${videoSummary(encoder.videoMode, encoder.crf, encoder.preset)}`,
          `Audio : ${audioSummary(encoder.audioCodecRules, encoder.audioBitrate)}`,
          `Conteneur : ${(encoder.container ?? "mkv").toUpperCase()}`,
        ]),
    `Sous-titres : ${String(encoder.subExtractFormat)}`,
  ]);

  // ── Sélecteur de préréglage (bouton à côté de Logs) : choisir le préréglage global, pas ouvrir l'espace ──
  // Mêmes modèles et mêmes effets que le menu Encodage › Presets ▸ (presetsMenuModel) : les deux modes en tête, puis
  // le préréglage global (le choisir ne change pas le mode).
  let presetMenu = $state<{ x: number; y: number } | null>(null);
  const assignEntries = $derived(autoAssignEntries(encoder.assignMode));
  function openPresetMenu(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    presetMenu = presetMenu ? null : { x: r.left, y: r.top - 4 };
  }
  function pickPreset(id: string) {
    presetMenu = null;
    encoder.applyPreset(id);
  }
  function pickAssignMode(mode: AssignMode) {
    presetMenu = null;
    if (mode !== encoder.assignMode) encoder.setAssignMode(mode);
  }

  // ── Erreurs : UNE seule pastille, quel que soit l'état ──────────────────
  // En fin de lot : les échecs du résumé ; sinon : les fichiers en erreur de la liste active.
  function failName(r: { name: string; path: string }): string {
    const f = encoder.files.find((x) => x.filename === r.name || x.path === r.path);
    return f ? outputName(f) : r.name;
  }
  let errorItems = $derived.by<{ name: string; path: string; reason: string | null }[]>(() =>
    mode === "summary" && view
      ? view.failed.map((r) => ({ name: failName(r), path: r.path, reason: shortErrorReason(r.error_msg) }))
      : activeFiles
          .filter((f) => f.status === "error")
          .map((f) => ({ name: outputName(f), path: f.path, reason: shortErrorReason(f.error_msg) })),
  );
  let errorNoun = $derived(mode === "summary" ? "échec" : "erreur");

  let errOpen = $state(false);
  let errWrap = $state<HTMLElement | null>(null);
  $effect(() => {
    if (errorItems.length === 0) errOpen = false;
  });
  function onWindowClick(e: MouseEvent) {
    if (errOpen && errWrap && !errWrap.contains(e.target as Node)) errOpen = false;
    if (detailOpen && !(e.target as Element | null)?.closest?.("[data-batch-detail]")) detailOpen = false;
  }
  function onWindowKey(e: KeyboardEvent) {
    if (e.key === "Escape" && errOpen) errOpen = false;
    if (e.key === "Escape" && detailOpen) detailOpen = false;
  }
  function openError(path: string) {
    errOpen = false;
    inspector.showFileInfos(path);
  }

  // ── Détail du lot (en cours / en attente / erreurs avec cause) au clic sur l'avancement, comme 7-Zip ──
  let detailOpen = $state(false);
  let detail = $derived(batchDetail(activeFiles, outputName, (f) => shortErrorReason(f.error_msg)));
  $effect(() => {
    if (mode !== "encoding") detailOpen = false;
  });
  const ROW_LABEL = { encoding: "En cours", queued: "En attente", error: "Erreur" } as const;
  function openDetailRow(path: string) {
    detailOpen = false;
    inspector.showFileInfos(path);
  }

  // ── Annonce lecteur d'écran : uniquement sur changement d'état (pas à chaque %) ──
  let announce = $derived.by(() => {
    if (mode === "review") return "Revue avant encodage : le lot attend votre confirmation";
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

  // ── Commandes du lot (ex-FileToolbar) : Lancer · Pause · Annuler · Suivant · Réessayer ──
  let encodeTargetCount = $derived(
    encoder.encodeSelectionMode && encoder.selectedForEncoding.size > 0
      ? encoder.selectedForEncoding.size
      : encoder.files.filter((f) => f.status === "ready").length,
  );
  let canEncode = $derived(!encoder.encoding && !encoder.analysis.active && encodeTargetCount > 0);
  let failedCount = $derived(encoder.files.filter(isRetryable).length);
  // Plus rien à encoder mais des échecs : « Réessayer » prend la place de « Lancer ».
  let retryMode = $derived(!encoder.encoding && failedCount > 0 && encodeTargetCount === 0);
  let hasNextFile = $derived((encoder.progress?.file_total ?? 0) > 1);
</script>
<svelte:window onclick={onWindowClick} onkeydown={onWindowKey} />

<span class="sr-only" aria-live="polite" aria-atomic="true">{announce}</span>

<!-- Conteneur toujours rendu : réserve la place, rien ne saute entre les états -->
<div class="sb" class:sb--paused={isPaused}>

  <!-- ══ COMMANDES : tout à gauche ; Lancer est la seule action en accent ══ -->
  <div class="sb-run" role="group" aria-label="Commandes du lot">
    {#if mode === "review"}
      <!-- Revue : le lancement se confirme ici, au même endroit que le clic qui a ouvert la revue ; l'abandon est dans
           le bandeau de la revue (et Échap). -->
      {@const l = startRecapUi.launcher}
      <Button variant="primary" size="lg" disabled={!l || l.disabled} title={withShortcut("Lancer l'encodage", "start-encoding")}
        onclick={() => l?.run()}>
        <Play class="ico" /><span>{l?.label ?? "Lancer"}</span>
      </Button>
    {:else if encoder.encoding}
      <Button variant="secondary" size="lg" aria-label={encoder.paused ? "Reprendre" : "Pause"}
        title={withShortcut(encoder.paused ? "Reprendre l'encodage" : "Mettre en pause", "pause-resume")}
        onclick={() => (encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding())}>
        {#if encoder.paused}<Play class="ico" /><span>Reprendre</span>{:else}<Pause class="ico" /><span>Pause</span>{/if}
      </Button>
      <Button variant="ghost" size="lg" class="sb-ico" aria-label="Annuler" title="Annuler l'encodage" onclick={() => encoder.cancelEncoding()}>
        <X class="ico" />
      </Button>
      {#if hasNextFile}
        <Button variant="ghost" size="lg" class="sb-ico" aria-label="Suivant" disabled={encoder.paused}
          title={encoder.paused ? "Reprenez l'encodage pour passer au fichier suivant" : "Ignorer ce fichier et passer au suivant"}
          onclick={() => encoder.skipEncoding()}>
          <SkipForward class="ico" />
        </Button>
      {/if}
    {:else if encoder.extractingSubs}
      <Button variant="secondary" size="lg" aria-label={extractPaused ? "Reprendre l'extraction" : "Mettre l'extraction en pause"}
        title={withShortcut(extractPaused ? "Reprendre l'extraction" : "Mettre l'extraction en pause", "pause-resume")}
        onclick={() => (extractPaused ? encoder.resumeSubtitleExtraction() : encoder.pauseSubtitleExtraction())}>
        {#if extractPaused}<Play class="ico" /><span>Reprendre</span>{:else}<Pause class="ico" /><span>Pause</span>{/if}
      </Button>
      <Button variant="ghost" size="lg" class="sb-ico" aria-label="Annuler l'extraction" title="Annuler l'extraction" onclick={() => encoder.cancelSubtitleExtraction()}>
        <X class="ico" />
      </Button>
      <Button variant="ghost" size="lg" class="sb-ico" aria-label="Suivant" title="Ignorer ce fichier et passer au suivant" onclick={() => encoder.skipSubtitleExtraction()}>
        <SkipForward class="ico" />
      </Button>
    {:else if retryMode}
      <Button variant="primary" size="lg" title={withShortcut(`Relancer les ${failedCount} fichier${failedCount > 1 ? "s" : ""} en échec`, "start-encoding")} onclick={() => encoder.retryFailed()}>
        <RotateCcw class="ico" /><span>Réessayer {failedCount} fichier{failedCount > 1 ? "s" : ""}</span>
      </Button>
    {:else}
      <Button variant="primary" size="lg" data-tour="encode" disabled={!canEncode}
        title={canEncode ? `${withShortcut(`Lancer (${encodeTargetCount})`, "start-encoding")}\n${destLine}` : (blockReason ?? "Aucun fichier prêt à encoder")}
        onclick={() => encoder.startEncoding()}>
        <Play class="ico" fill="currentColor" stroke="none" />
        <span>Lancer{#if encodeTargetCount > 0}&nbsp;<Num value={encodeTargetCount} /> fichier{encodeTargetCount > 1 ? "s" : ""}{/if}</span>
      </Button>
    {/if}
  </div>

  <!-- ══ CENTRE : ligne de texte (état du lot) + barre segmentée ══ -->
  <div class="sb-center">
  {#key mode}
  <div class="sb-main" class:sb-main--fit={mode === "idle"} in:stripIn>
    {#if mode === "review"}
      <ClipboardList class="ico" aria-hidden="true" />
      <span class="state">Revue du lot</span>
      <span class="sep" aria-hidden="true"></span>
      <span class="filename">Vérifiez les réglages et les fichiers, puis lancez{shortcutLabel("start-encoding") ? ` (${shortcutLabel("start-encoding")})` : ""} ou annulez (Échap).</span>
    {:else if mode === "encoding"}
      {#if paused}
        <PauseCircle class="ico text-warning" aria-hidden="true" />
      {:else}
        <span class="dot" aria-hidden="true"></span>
      {/if}
      {#if p}
        {@const name = currentFile ? outputName(currentFile) : p.file_name}
        {@const gainTip = batchGain ? ` — gain estimé sur le lot : ${batchGain.gainPct.toFixed(1)} %` : ""}
        <Button
          variant="ghost"
          size="sm"
          class="sb-btn sb-btn--state"
          data-batch-detail
          aria-expanded={detailOpen}
          aria-haspopup="true"
          title={`Lot : ${Math.floor(linePct)} % — fichier en cours : ${Math.floor(p.percent)} %${gainTip}\nAfficher le détail du lot`}
          onclick={() => (detailOpen = !detailOpen)}
        >
          <span class="state" class:state--warn={paused}>
            {#if paused}Pause · {/if}<Num value={p.file_index + 1} />/<Num value={p.file_total} />
            {#if p.file_total > 1} · <Num value={Math.floor(linePct)} suffix=" %" />{/if}
          </span>
        </Button>
        <span class="sep" aria-hidden="true"></span>
        {#if currentFile}
          <Button
            variant="ghost"
            size="sm"
            class="sb-btn sb-btn--name"
            title={`${name} — afficher les infos dans l'inspecteur`}
            onclick={() => inspector.showFileInfos(currentFile.path)}
          ><span class="filename">{name}</span></Button>
        {:else}
          <span class="filename" title={name}>{name}</span>
        {/if}
        <span class="spacer"></span>
        {#if batchRun.timeline?.timed && batchRun.timeline.endMs}
          <span class="item" title="Heure de fin prévue du lot">fin vers <b>{clock(batchRun.timeline.endMs)}</b></span>
        {/if}
        <span class="item" title="Vitesse moyenne">
          <b>{#if speedKnown}<Num value={p.speed} decimals={1} suffix="x" />{:else}—{/if}</b>
        </span>
      {:else}
        <span class="state">Démarrage…</span>
      {/if}

    {:else if mode === "extracting"}
      {#if extractPaused}
        <PauseCircle class="ico text-warning" aria-hidden="true" />
      {:else}
        <span class="dot" aria-hidden="true"></span>
      {/if}
      {#if sp}
        {@const name = spFile ? outputName(spFile) : sp.file_name}
        <span class="state" class:state--warn={extractPaused}>
          {extractPaused ? "Pause · " : ""}Sous-titres <Num value={sp.file_index + 1} />/<Num value={sp.file_total} />
          · <Num value={Math.floor(extractPercent)} suffix=" %" />
        </span>
        <span class="sep" aria-hidden="true"></span>
        <span class="filename" title={name}>{name}</span>
      {:else}
        <span class="state">Démarrage…</span>
      {/if}

    {:else if mode === "summary" && s && view}
      {#if view.wasCancelled}
        <XCircle class="ico text-warning" aria-hidden="true" />
      {:else}
        <CircleCheck class="ico text-success" aria-hidden="true" />
      {/if}
      <span
        class="state"
        title={[
          view.wasCancelled ? "Lot annulé" : "Lot terminé",
          view.cancelledCount > 0 ? `${view.cancelledCount} annulé${view.cancelledCount > 1 ? "s" : ""}` : "",
          view.skippedCount > 0 ? `${view.skippedCount} ignoré${view.skippedCount > 1 ? "s" : ""}` : "",
        ].filter(Boolean).join(" · ")}
      ><Num value={view.okCount} />/<Num value={view.total} /> <span class="opt-wide lbl">{view.wasCancelled ? "annulé" : "réussis"}</span></span>
      <span class="sep" aria-hidden="true"></span>
      <span class="item" title="Réduction de taille (source → sortie)">
        <b class="gain">{signedGain(s.total_original_mb, s.total_encoded_mb)}</b>
        <span class="opt-wide lbl">· {formatSize(s.total_original_mb)} → {formatSize(s.total_encoded_mb)}</span>
      </span>
      {#if batchRun.endedAt}
        <span class="item opt-wide" title="Heure de fin du lot">à <b>{clock(batchRun.endedAt)}</b></span>
      {/if}

    {:else}
      <span class="dot dot--idle" class:dot--ready={readyCount > 0} aria-hidden="true"></span>
      <span class="state">{agg.count === 0 ? "Aucun fichier" : (blockReason ?? "Prêt")}</span>
      <span class="sep" aria-hidden="true"></span>
      {#if agg.count === 0}
        <span class="hint">Ajoutez des fichiers pour commencer</span>
      {:else}
        <span class="item">
          {#if selectionActive}<span class="tag">Sélection</span>{/if}
          <b><Num value={agg.count} /></b> fichier{agg.count > 1 ? "s" : ""} ·
          <b>{formatSize(agg.totalMb)}</b>
          {#if est?.sizeUnchanged}
            <span title={est.sizeTitle} class="item-est item-est--same"><span class="lbl" aria-hidden="true">→</span> taille inchangée</span>
          {:else if est?.sizeLabel}
            <span title={est.sizeTitle} class="item-est"><span class="lbl" aria-hidden="true">→</span> <b>{est.sizeLabel}</b></span>
          {/if}
        </span>
        <Button variant="ghost" size="sm" class="sb-btn sb-btn--out" title={outTitle} onclick={() => void windows.open({ id: outWindow })}>
          <FolderOutput class="ico-sm" aria-hidden="true" /><span class="out-name">{outName}</span>
        </Button>
        {#if est && !est.timeLabel}
          <span class="item dim opt-xwide" title={est.timeTitle}>durée connue après 3 encodages</span>
        {/if}
        {#if agg.subCount > 0}
          <span class="item opt-xwide"><b><Num value={agg.subCount} /></b> {agg.subCount > 1 ? "sous-titres" : "sous-titre"}</span>
        {/if}
      {/if}
    {/if}
  </div>
  {/key}
  {#if mode === "extracting"}
    <BatchSegments files={[]} continuous percent={linePct} paused={isPaused} label={lineLabel} />
  {:else if (mode === "encoding" || mode === "summary") && batchRun.timeline}
    <!-- Encodage : frise du lot (blocs au temps d'encodage, trait « maintenant ») à la place des segments. -->
    <BatchTimeline variant="strip" onpick={(path) => inspector.showFileInfos(path)}
      oncontext={(e, path) => window.dispatchEvent(new CustomEvent("queue:file-menu", { detail: { x: e.clientX, y: e.clientY, path } }))} />
  {:else if activeFiles.length > 0 && segmentsInformative}
    <BatchSegments files={activeFiles} percent={linePct} paused={isPaused} label={lineLabel} runPercent={mode === "encoding" && p ? p.percent : null} />
  {/if}

  {#if detailOpen && mode === "encoding"}
    <div class="detail-pop" data-batch-detail role="region" aria-label="Détail du lot">
      <p class="detail-head">{batchDetailHeading(detail)}</p>
      <ul class="detail-list">
        {#each detail.rows as r (r.path)}
          <li>
            <Button variant="ghost" size="sm" class="detail-item" title="{r.name}\nAfficher les infos dans l'inspecteur" onclick={() => openDetailRow(r.path)}>
              <span class="detail-name">{r.name}</span>
              <span class="detail-state detail-state--{r.state}">{r.state === "error" ? (r.reason ?? "Cause non détaillée") : ROW_LABEL[r.state]}</span>
            </Button>
          </li>
        {/each}
      </ul>
      {#if detail.hidden > 0}<p class="detail-more">… et {detail.hidden} autre{detail.hidden > 1 ? "s" : ""}</p>{/if}
    </div>
  {/if}
  </div>

  <!-- ══ BLOC CHIFFRÉ : restant (encodage) · durée estimée (repos) · durée (fin de lot) ══ -->
  {#if figure}
    <div class="sb-figure" title={figure.title}>
      <span class="fig-lbl">{figure.label}</span>
      <span class="fig-val">{figure.value}</span>
    </div>
  {/if}

  <!-- ══ DROITE : actions, alertes, erreurs, logs (segments pleine hauteur) ══ -->
  <div class="sb-right">
    {#if mode === "idle"}
      <Button
        variant="ghost"
        size="sm"
        class="sb-btn"
        aria-haspopup="menu"
        aria-expanded={!!presetMenu}
        disabled={encoder.encoding}
        onclick={openPresetMenu}
        title={`Préréglage — cliquer pour en choisir un autre\n${settingsLines.join("\n")}`}
        aria-label="Préréglage : {settingsLines.join(', ')}. Choisir un autre préréglage"
      >
        <PresetIcon class="ico-sm" aria-hidden="true" />
        <span class="preset-val">{presetShort}</span>
      </Button>
    {:else if mode === "extracting"}
      <Button
        variant="ghost"
        size="sm"
        class="sb-btn"
        onclick={() => encoder.showExtractionPanel()}
        title="Afficher le panneau d'extraction"
        aria-label="Afficher le panneau d'extraction"
      >
        <PanelRightOpen class="ico-sm" aria-hidden="true" />
        <span class="opt-wide">Détails</span>
      </Button>
    {:else if mode === "summary" && s}
      <Button
        variant="ghost"
        size="sm"
        class="sb-btn"
        onclick={() => (batchRun.ended ? renderView.show(true) : batchSummaryUi.open())}
        title={batchRun.ended ? "Afficher le bilan du lot (résultats, vérification, qualité, rapport)" : "Ouvrir la synthèse du lot (vérification, qualité, rapport)"}
        aria-label="Ouvrir la synthèse du lot"
      >
        <ListChecks class="ico-sm" aria-hidden="true" />
        <span class="opt-wide">Synthèse</span>
      </Button>
      {#if doneCount > 0}
        <Button
          variant="ghost"
          size="sm"
          class="sb-btn"
          onclick={() => encoder.clearDone()}
          title="Vider les terminés : retirer de la liste les fichiers terminés (annulable)"
          aria-label="Vider les terminés : retirer {doneCount} fichier{doneCount > 1 ? 's' : ''} terminé{doneCount > 1 ? 's' : ''} de la liste"
        >
          <ListX class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}
    {/if}

    <!-- Contrôles avant encodage + tâches d'analyse en arrière-plan (n'apparaissent que s'il y a quelque chose à dire) -->
    <DockAlerts />

    {#if errorItems.length > 0}
      <div class="err-wrap" bind:this={errWrap}>
        <Button
          variant="ghost"
          size="sm"
          class="sb-btn sb-btn--danger"
          aria-expanded={errOpen}
          aria-haspopup="true"
          title="{errorItems.length} {errorNoun}{errorItems.length > 1 ? 's' : ''} — afficher la liste"
          onclick={() => (errOpen = !errOpen)}
        >
          <TriangleAlert class="ico-sm" aria-hidden="true" />
          <Num value={errorItems.length} />
          <span class="opt-wide">{errorNoun}{errorItems.length > 1 ? "s" : ""}</span>
        </Button>
        {#if errOpen}
          <ul class="err-pop" aria-label="Fichiers en {errorNoun}">
            {#each errorItems as it (it.path)}
              <li>
                <Button
                  variant="ghost"
                  size="sm"
                  class="err-item"
                  title="{it.name}{it.reason ? ` — ${it.reason}` : ''}\nAfficher les infos dans l'inspecteur"
                  onclick={() => openError(it.path)}
                >
                  <span class="err-name">{it.name}</span>
                  <span class="err-reason">{it.reason ?? "Cause non détaillée : voir les infos du fichier"}</span>
                </Button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}

    <LogsButton compact />
  </div>
</div>

{#if presetMenu}
  <!-- Menu ouvert vers le HAUT (barre en bas de la fenêtre) : `Menu` borne lui-même la position dans l'écran. -->
  <Menu x={presetMenu.x} y={presetMenu.y} anchor="cursor" label="Choisir un préréglage" onclose={() => (presetMenu = null)}>
    {#each assignEntries as a (a.mode)}
      <MenuItem checked={a.checked} onclick={() => pickAssignMode(a.mode)}>{a.label}</MenuItem>
    {/each}
    <MenuSeparator />
    {#each presetMenuItems as it (it.id)}
      {@const Ico = iconOf(it.iconKey)?.component}
      <MenuItem checked={it.active} disabled={it.readOnly} hint={it.hint ?? undefined} onclick={() => { if (!it.readOnly) pickPreset(it.id); }}>
        {#if Ico}<Ico class="ico-sm" aria-hidden="true" />{/if}{it.label}
      </MenuItem>
    {/each}
    <MenuSeparator />
    <MenuItem onclick={() => { presetMenu = null; onOpenEncoding?.(); }}>Gérer les préréglages…</MenuItem>
  </Menu>
{/if}

<style>
  /* Barre de rendu : remplit la hauteur (fixe, --statusbar-h) du bandeau .progress-dock. */
  .sb {
    flex: 1 1 0;
    min-width: 0;
    align-self: stretch;
    display: flex;
    align-items: stretch;
    position: relative;
    container-type: inline-size;
    font-size: var(--fs-xs);
    line-height: 1;
    color: var(--color-subtext);
  }

  /* Commandes : à gauche, boutons pleine taille (--ctl-h-lg), séparées du lot par un filet. */
  .sb-run {
    flex: 0 0 auto; display: flex; align-items: center; gap: var(--sp-2);
    padding: 0 var(--sp-5); border-right: 1px solid var(--color-border);
  }
  .sb-run :global(.btn) { font-size: var(--fs-sm); }
  .sb-run :global(.ico) { width: 16px; height: 16px; }
  .sb-run :global(.btn.sb-ico) { width: var(--ctl-h-lg); padding: 0; }

  /* Centre : deux lignes (texte du lot, barre segmentée), ancre des popovers du lot. */
  .sb-center {
    flex: 1 1 0; min-width: 0; position: relative;
    display: flex; flex-direction: column; justify-content: center; gap: var(--sp-3);
    padding: 0 var(--sp-5);
  }
  .sb-main {
    min-width: 0; height: 20px;
    display: flex; align-items: center; gap: var(--sp-4);
    overflow: hidden; white-space: nowrap;
  }
  /* Repos : un élément qui ne tient plus passe à la ligne suivante, masquée (hauteur fixe) : il disparaît entier, dans
     l'ordre inverse d'importance (les derniers d'abord), au lieu d'être tronqué en « Rangement au… ». */
  .sb-main--fit { flex-wrap: wrap; align-content: flex-start; }
  /* Segments cliquables de la ligne de texte : compacts (la ligne ne fait que 20 px). */
  .sb-main :global(.sb-btn) { height: 20px; border-radius: var(--r-ctl); }

  /* Bloc chiffré : libellé discret au-dessus, valeur en semibold (hiérarchie typographique, pas de boîte). */
  .sb-figure {
    flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; justify-content: center; gap: var(--sp-1);
    padding: 0 var(--sp-5); border-left: 1px solid var(--color-border);
    font-variant-numeric: tabular-nums; white-space: nowrap;
  }
  .fig-lbl { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .fig-val { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }

  .sb-right { flex: 0 0 auto; display: flex; align-items: stretch; border-left: 1px solid var(--color-border); }
  .sb-right > :global(*) { flex-shrink: 0; }

  .spacer { flex: 1; min-width: 8px; }
  .sep { width: 1px; height: 12px; background: var(--color-border); flex-shrink: 0; }

  .state { font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; flex-shrink: 0; }
  .state--warn { color: var(--color-warning); }
  .lbl { font-weight: 400; color: var(--color-subtext); }
  .hint { color: var(--color-subtext2); overflow: hidden; text-overflow: ellipsis; }
  .item { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .item.dim { color: var(--color-subtext2); }  /* sans opacité : le contraste reste ≥ 4,5:1 */
  .item-est { display: inline-flex; align-items: center; gap: 4px; }
  .item-est--same { color: var(--color-subtext); }
  /* Hiérarchie : seul l'état (.state) est en 600 ; les valeurs sont en texte clair, les libellés atténués (.lbl). */
  .item b { font-weight: 400; color: var(--color-text); }
  .gain { color: var(--color-success) !important; }
  .tag { color: var(--color-subtext); margin-right: 2px; }
  .filename { color: var(--color-text); overflow: hidden; text-overflow: ellipsis; min-width: 0; }

  :global(.sb .ico) { width: 14px; height: 14px; flex-shrink: 0; }
  :global(.sb .ico-sm) { width: 12px; height: 12px; flex-shrink: 0; }
  :global(.sb .muted) { color: var(--color-subtext2); }
  :global(.sb .accent) { color: var(--color-accent); }

  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); flex-shrink: 0; }
  .dot--idle { background: var(--color-subtext2); opacity: 0.6; }
  .dot--ready { background: var(--color-success); opacity: 1; }

  /* Segments cliquables : plats, pleine hauteur, fond au survol (comme une barre d'état d'éditeur). */
  .sb :global(.sb-btn) {
    height: 100%; min-height: 0; padding: 0 8px; gap: 5px;
    border-color: transparent; border-radius: 0; background: transparent;
    font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
  }
  .sb :global(.sb-btn:hover),
  .sb :global(.sb-btn[aria-expanded="true"]) { background: linear-gradient(var(--hover-veil), var(--hover-veil)); color: var(--color-text); }
  .sb :global(.sb-btn--danger) { color: var(--color-danger); }
  .sb :global(.sb-btn--name) { height: 100%; padding: 0 6px; min-width: 0; flex: 0 1 auto; color: var(--color-text); }
  /* Préréglage : en entier (les noms sont courts) ; seuls les noms personnalisés très longs sont coupés, à 220 px. */
  .preset-val { white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; color: var(--color-text); flex: none; }

  /* Erreurs : popover vers le HAUT (barre en bas), ancré à DROITE. */
  .err-wrap { position: relative; display: flex; align-items: stretch; }
  .err-pop {
    position: absolute; bottom: calc(100% + 4px); right: 0; z-index: 30;
    min-width: 220px; max-width: 420px; max-height: 200px; overflow: auto;
    margin: 0; padding: 4px; list-style: none;
    background: var(--color-layer-2); border: 1px solid var(--color-border);
    border-radius: var(--radius-sm); box-shadow: var(--shadow-menu);
  }
  .err-pop :global(.err-item) {
    display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; height: auto; min-height: 0; padding: 4px 6px; justify-content: flex-start;
    font-size: var(--fs-xs); text-align: left;
  }
  .err-name { max-width: 100%; font-family: var(--font-mono), monospace; color: var(--color-danger); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .err-reason { max-width: 100%; color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Détail du lot : popover vers le HAUT, ancré à GAUCHE (sous l'avancement qui l'ouvre). */
  /* Destination : nom du dossier seul (chemin complet en infobulle). Jamais tronquée : elle disparaît entière quand la
     barre manque de place (requêtes de conteneur plus bas). */
  .sb :global(.sb-btn--out) { padding: 0 6px; flex: none; }
  .out-name { white-space: nowrap; }
  .sb :global(.sb-btn--state) { padding: 0 6px; margin-left: -6px; }
  .detail-pop {
    position: absolute; bottom: calc(100% + 4px); left: var(--sp-5); z-index: 30;
    min-width: 260px; max-width: 460px; padding: 4px;
    background: var(--color-layer-2); border: 1px solid var(--color-border);
    border-radius: var(--radius-sm); box-shadow: var(--shadow-menu);
  }
  .detail-head { margin: 0; padding: 4px 6px 6px; font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .detail-list { margin: 0; padding: 0; list-style: none; max-height: 220px; overflow: auto; }
  .detail-pop :global(.detail-item) {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; height: auto; min-height: 0; padding: 4px 6px;
    font-size: var(--fs-xs); text-align: left;
  }
  .detail-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .detail-state { flex-shrink: 1; max-width: 55%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }
  .detail-state--encoding { color: var(--color-accent); }
  .detail-state--error { color: var(--color-danger); }
  .detail-more { margin: 0; padding: 4px 6px; color: var(--color-subtext2); }

  /* Réduction progressive : on retire d'abord le moins important. */
  @container (max-width: 960px) { .opt-xwide { display: none; } }
  @container (max-width: 760px) { .opt-wide, .sb :global(.sb-btn--out) { display: none; } }
  @container (max-width: 560px) {
    .filename, .spacer, .preset-val, .sb-figure { display: none; }
    .sb :global(.sb-btn--name) { display: none; }
  }
</style>
