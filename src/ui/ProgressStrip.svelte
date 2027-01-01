<!--
  ProgressStrip — barre du bas (--statusbar-h), toujours visible. Maquette « Ligne » validée le 2027-01-01 :

    ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯▯   ← avancement du lot, sur toute la largeur
    ● 5 sur 12 · 38 %  nom.mkv      Vitesse  Reste  Fin   Voir le lot  (!) 1 à voir   [Pause] Annuler ⏭

  Un fichier par segment (BatchTimeline pendant et après un lot, BatchSegments sinon). À gauche, l'état en clair ; puis
  les chiffres du moment, l'accès au lot ou au bilan, « N à voir » (contrôles et échecs réunis, DockAlerts), et les
  commandes tout à droite, l'action principale au même endroit dans tous les états.

  Règle « un propriétaire par info » : % et temps restant du FICHIER → ligne du tableau et inspecteur ; avancement du
  LOT → ici ; résultat détaillé → bilan de fin de lot.
-->
<script lang="ts">
  import BatchSegments from "#components/BatchSegments.svelte";
  import { confirmCancelEncoding } from "#lib/actions/cancelEncoding";
  import BatchTimeline from "#components/encoding/BatchTimeline.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { encodeBlockReason } from "#lib/stores/encoding/encodeGate";
  import Num from "#components/Num.svelte";
  import DockAlerts from "#components/DockAlerts.svelte";
  import { motionMs, motionReduced } from "#lib/motion";
  import { Button } from "#components/base";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { retryCounts, retryTitle } from "#lib/encoding/retryLabel";
  import { shortcutLabel, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { isStrayClick } from "#lib/ui/clickGuard";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { formatTime, formatSize } from "#lib/utils";
  import { durText } from "#lib/encoding/renderModel";
  import { donePaths } from "#lib/fileTable/doneFiles";
  import { explainAnalysisError, isUnreadable } from "#lib/stores/encoding/analysisError";
  import { shortErrorReason } from "#lib/stores/encoding/errorReason";
  import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { useBatchEstimate } from "#lib/stores/encoding/useBatchEstimate.svelte";
  import {
    aggregateFiles,
    computeExtractPercent,
    computeTotalPercent,
    estimateBatchGain,
    lotResultText,
    findByProgressName,
    isSelectionActive,
    isSpeedKnown,
    outputName,
    selectActiveFiles,
    summarize,
  } from "#lib/stores/encoding/progressView";
  import {
    Pause,
    Play,
    RotateCcw,
    SkipForward,
    X,
    ListChecks,
    ListX,
    PanelRightOpen,
  } from "@lucide/svelte";
  import { toggleBatchRun, toggleBatchSummary } from "#lib/stores/app/goToQueue";
  import { fileDragOver } from "#lib/stores/app/fileDragOver.svelte";
  import { VIDEO_EXTENSIONS } from "#lib/fileTable/videoFormats";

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
  const destLine = $derived(
    lib.enabled
      ? `Rangement automatique dans : ${libRoots.length ? libRoots.join(", ") : "aucun dossier réglé"}`
      : `Sortie : ${outDir || "à côté de chaque source"}`,
  );

  /** « −56 % » si le lot a réduit la taille, « +5 % » s'il l'a augmentée (maquette L1-08, comme la synthèse), « -- » si inconnu. */
  function signedGain(before: number, after: number): string {
    if (before <= 0) return "--";
    const g = Math.round((100 * (before - after)) / before);
    return g >= 0 ? `−${g} %` : `+${-g} %`;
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
    // Bilan du lot précédent : seulement tant qu'aucun nouveau fichier n'est prêt. Dès qu'il y en a, la barre montre le
    // lot à venir (le bilan reste ouvert par le bouton « Dernier bilan »). Affichage seul.
    // File vidée : plus de bilan dans la barre (« Aucun fichier dans la file », maquette L1-01) ; il reste au bouton « Dernier bilan ».
    : encoder.summary && encoder.files.length > 0 && !encoder.files.some((f) => f.status === "ready") ? "summary"
    : "idle",
  );

  // Revue, « Lancer », « Pause » puis « Reprendre » se succèdent au même endroit : la fin d'un double-clic ne doit pas
  // toucher le suivant (un clic de trop sur Pause relançait aussitôt l'encodage).
  let shownAt = 0;
  $effect(() => { void mode; void encoder.paused; shownAt = performance.now(); });
  const deliberate = (run: () => void) => () => { if (!isStrayClick(shownAt, performance.now())) run(); };

  let p = $derived(encoder.progress);
  let sp = $derived(encoder.subExtractProgress);
  let s = $derived(encoder.summary);
  let paused = $derived(encoder.paused);
  /** Pause demandée entre deux fichiers : dite seulement si elle tarde, pour ne pas clignoter à chaque pause. */
  let pausing = $state(false);
  $effect(() => {
    if (!encoder.pausePending) { pausing = false; return; }
    const t = setTimeout(() => { pausing = true; }, 150);
    return () => clearTimeout(t);
  });
  let extractPaused = $derived(encoder.extractPaused);
  let isPaused = $derived((mode === "encoding" && paused) || (mode === "extracting" && extractPaused));

  let sel = $derived({
    encodeMode: encoder.encodeSelectionMode,
    encodeSelected: encoder.selectedForEncoding,
    extractMode: encoder.extractSelectionMode,
    extractSelected: encoder.selectedForExtraction,
  });
  let activeFiles = $derived(selectActiveFiles(encoder.files, sel));
  /** Bilan : seulement les fichiers du lot (un fichier illisible resté dans la liste ne le met pas en rouge). */
  let summaryFiles = $derived.by(() => { const lot = new Set(s?.files.map((r) => r.path)); return encoder.files.filter((f) => lot.has(f.path)); });
  let selectionActive = $derived(isSelectionActive(sel));
  let agg = $derived(aggregateFiles(activeFiles));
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
  // Gain estimé du lot (arrondi) : « −55 % » ; null sans estimation de taille.
  // « fichiers » seulement si tous les éléments glissés sont des vidéos (un dossier n'est pas un fichier).
  let dragNoun = $derived.by(() => {
    const ps = fileDragOver.paths;
    const all = ps.every((p) => VIDEO_EXTENSIONS.includes(p.split(".").pop()?.toLowerCase() ?? ""));
    return (all ? "fichier" : "élément") + (ps.length > 1 ? "s" : "");
  });
  /** Fichiers encore en analyse (maquette L1-07 : « 3 en analyse · … »). */
  let analysingCount = $derived(encoder.files.filter((f) => f.status === "analysing" || f.status === "pending").length);
  let estGainPct = $derived.by(() => {
    const r = estimate.raw;
    return r && r.expected_bytes !== null && r.source_bytes > 0 ? Math.round((1 - r.expected_bytes / r.source_bytes) * 100) : null;
  });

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

  // ── Chiffres du moment (deux ou trois), libellé au-dessus ; `wide` : masqué en fenêtre étroite ──
  interface Figure { label: string; value: string; title?: string; wide?: boolean }
  /** « À gagner ≈ 13,2 Go » ; `null` si la taille de sortie n'est pas estimée ou ne change presque pas. */
  function gainFigure(mb: number | null, approx: boolean, title?: string): Figure | null {
    if (mb === null || Math.abs(mb) < 1) return null;
    const value = `${approx ? "≈ " : ""}${formatSize(Math.abs(mb))}`;
    return { label: mb < 0 ? (approx ? "En plus" : "Alourdi de") : approx ? "À gagner" : "Gagné", value, title };
  }
  let figures = $derived.by<Figure[]>(() => {
    const out: (Figure | null)[] = [];
    if (mode === "review") {
      const l = startRecapUi.launcher;
      if (l) out.push(gainFigure(l.gainMb, true), l.endAt !== null ? { label: "Fin prévue", value: `vers ${clock(l.endAt)}`, title: "Si vous lancez maintenant" } : null);
    } else if (mode === "encoding" && p) {
      const end = batchRun.timeline?.timed ? batchRun.timeline.endMs : null;
      out.push({ label: "Vitesse", value: speedKnown && !paused ? `${p.speed.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×` : "—", title: "Vitesse moyenne", wide: true },
        { label: "Reste", value: remaining, title: "Temps restant pour toute la file" },
        end && !paused ? { label: "Fin", value: `vers ${clock(end)}`, title: "Heure de fin prévue du lot" } : null);
    } else if (mode === "summary" && s) {
      out.push(s.total_original_mb > 0 ? gainFigure(s.total_original_mb - s.total_encoded_mb, false, "Place gagnée sur les fichiers réussis") : null,
        { label: "Durée", value: durText(s.total_secs), title: "Durée totale du lot" },
        batchRun.endedAt ? { label: "Terminé à", value: clock(batchRun.endedAt), wide: true } : null);
    } else if (mode === "idle" && agg.count > 0) {
      const r = estimate.raw;
      const known = r && r.expected_bytes !== null && r.source_bytes > 0 && !est?.lowGain && !est?.sizeUnchanged;
      out.push(known ? gainFigure((r.source_bytes - r.expected_bytes!) / 1_048_576, true, est?.sizeTitle) : null,
        est?.timeLabel ? { label: "Durée estimée", value: est.timeLabel, title: est.timeTitle }
        : est ? { label: "Durée estimée", value: "après 3 encodages", title: est.timeTitle, wide: true } : null);
    }
    return out.filter((f): f is Figure => f !== null);
  });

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
          .map((f) => ({ name: outputName(f), path: f.path, reason: isUnreadable(f) ? explainAnalysisError(f.analysis_error, f.path).message : shortErrorReason(f.error_msg) })),
  );
  let errorNoun = $derived(mode === "summary" ? "échec" : "erreur");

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
        : `Encodage terminé, ${lotResultText(view.okCount, view.total, view.optimizedCount, lotSuspect)}`;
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
  // Échecs et fichiers ignorés (sortie déjà existante) sont relançables, mais pas nommés pareil.
  let retryC = $derived(retryCounts(encoder.files));
  // Plus rien à encoder mais des échecs : « Réessayer » prend la place de « Lancer ».
  /** Rien n'a échoué : les fichiers à relancer ont seulement été ignorés (sortie déjà présente). */
  let onlySkipped = $derived(encoder.files.every((f) => !isRetryable(f) || f.status === "skipped"));
  // Plus rien de prêt, mais des fichiers annulés : la barre propose d'abord de les reprendre (les échecs ensuite).
  let cancelledPaths = $derived(encoder.files.filter((f) => f.status === "cancelled").map((f) => f.path));
  let resumeMode = $derived(!encoder.encoding && !encoder.analysis.active && encodeTargetCount === 0 && cancelledPaths.length > 0);
  let retryMode = $derived(!encoder.encoding && failedCount > 0 && encodeTargetCount === 0 && !resumeMode);
  /** Échecs et fichiers ignorés de CE lot (la file peut en garder d'un lot précédent). */
  let lotFailed = $derived(view ? view.failed.length : 0);
  let lotSuspect = $derived(view ? view.suspect.length : 0);
  let lotSkipped = $derived(view ? view.skippedCount : 0);
  /** Lot fini, rien à relancer : le bilan devient l'action de la barre. */
  let summaryFirst = $derived(mode === "summary" && !retryMode && !resumeMode);
  /** Pastille devant l'état. */
  let tone = $derived(
    isPaused ? "warn" : mode === "encoding" || mode === "extracting" ? "run"
    : mode === "summary" ? (lotFailed > 0 ? "err" : view?.wasCancelled || lotSuspect > 0 ? "warn" : "ok") : "",
  );
  let hasNextFile = $derived((encoder.progress?.file_total ?? 0) > 1);
</script>

<span class="sr-only" aria-live="polite" aria-atomic="true">{announce}</span>

<!-- Conteneur toujours rendu : réserve la place, rien ne saute entre les états -->
<div class="sb">
  <!-- ══ AVANCEMENT : bord supérieur, toute la largeur ══ -->
  <div class="sb-line">
    {#if mode === "extracting"}
      <BatchSegments files={[]} continuous percent={linePct} paused={isPaused} label={lineLabel} />
    {:else if (mode === "encoding" || mode === "summary") && batchRun.timeline}
      <BatchTimeline variant="strip" onpick={(path) => inspector.showFileInfos(path)}
        oncontext={(e, path) => window.dispatchEvent(new CustomEvent("queue:file-menu", { detail: { x: e.clientX, y: e.clientY, path } }))} />
    {:else if activeFiles.length > 0}
      <BatchSegments files={mode === "summary" ? summaryFiles : activeFiles} percent={linePct} paused={isPaused} label={lineLabel} runPercent={mode === "encoding" && p ? p.percent : null} />
    {/if}
  </div>

  <!-- ══ ÉTAT ══ -->
  {#key mode}
  <div class="sb-main" in:stripIn>
    <span class="sb-dot sb-dot--{tone}" class:sb-dot--live={tone === "run"} aria-hidden="true"></span>
    {#if mode === "review"}
      <span class="state">Revue du lot</span>
      <span class="sub">Échap pour revenir à la file</span>
    {:else if mode === "encoding"}
      {#if p}
        {@const name = currentFile ? outputName(currentFile) : p.file_name}
        {@const gainTip = batchGain ? ` ; gain estimé sur le lot : ${batchGain.gainPct.toFixed(1)} %` : ""}
        <span class="state" title={`Lot : ${Math.floor(linePct)} % ; fichier en cours : ${Math.floor(p.percent)} %${gainTip}`}>
          {#if paused}En pause{" · "}{:else if pausing}Mise en pause…{" · "}{/if}<Num value={p.file_index + 1} />{" sur "}<Num value={p.file_total} />
          {#if p.file_total > 1}{" · "}<Num value={Math.floor(linePct)} suffix=" %" />{/if}
        </span>
        {#if currentFile}
          <Button variant="ghost" size="sm" class="sb-name" title={`${name}\nAfficher les infos dans l'inspecteur`}
            onclick={() => inspector.showFileInfos(currentFile.path)}><span class="sub">{name}</span></Button>
        {:else}
          <span class="sub" title={name}>{name}</span>
        {/if}
      {:else}
        <span class="state">Démarrage…</span>
      {/if}
    {:else if mode === "extracting"}
      {#if sp}
        {@const name = spFile ? outputName(spFile) : sp.file_name}
        <span class="state">
          {extractPaused ? "En pause · " : ""}Sous-titres <Num value={sp.file_index + 1} /> sur <Num value={sp.file_total} />
          · <Num value={Math.floor(extractPercent)} suffix=" %" />
        </span>
        <span class="sub" title={name}>{name}</span>
      {:else}
        <span class="state">Démarrage…</span>
      {/if}
    {:else if mode === "summary" && s && view}
      <span
        class="state"
        title={[
          view.wasCancelled ? "Lot annulé" : "Lot terminé",
          view.cancelledCount > 0 ? `${view.cancelledCount} annulé${view.cancelledCount > 1 ? "s" : ""}` : "",
          view.skippedCount > 0 ? `${view.skippedCount} ignoré${view.skippedCount > 1 ? "s" : ""}` : "",
          view.optimizedCount > 0 ? "Déjà optimisée : réencoder ne l'allégeait pas, la vidéo d'origine est gardée" : "",
          lotSuspect > 0 ? `${lotSuspect} à vérifier : vidéo produite, mais peut-être incomplète` : "",
        ].filter(Boolean).join(" · ")}
      >{view.wasCancelled ? `${view.okCount} sur ${view.total} · annulé` : lotResultText(view.okCount, view.total, view.optimizedCount, lotSuspect)}{#if lotFailed > 0}{" · "}{lotFailed} échec{lotFailed > 1 ? "s" : ""}{/if}{#if lotSkipped > 0}{" · "}{lotSkipped} ignoré{lotSkipped > 1 ? "s" : ""}{/if}</span>
      <!-- Aucun fichier réussi : pas de tailles à comparer. -->
      {#if s.total_original_mb > 0}
        <span class="sub" title="Réduction de taille (source → sortie)">{formatSize(s.total_original_mb)} → {formatSize(s.total_encoded_mb)}{" · "}{signedGain(s.total_original_mb, s.total_encoded_mb)}</span>
      {/if}
    {:else}
      {#if agg.count === 0}
        <!-- Glisser en cours au-dessus de la file vide (maquette L1-02) : « 5 fichiers à ajouter ». -->
        {#if fileDragOver.over && fileDragOver.paths.length > 0}
          <span class="state">{fileDragOver.paths.length} {dragNoun} à ajouter</span>
        {:else}
          <span class="state">Aucun fichier dans la file</span><span class="sub">Ajoutez ou déposez des vidéos</span>
        {/if}
      {:else}
        <!-- Maquette L1-03 : « 5 fichiers prêts » puis « 4,9 Go → ≈ 2,2 Go estimés · −55 % ». -->
        <!-- Sélection (maquette L1-09) : « 3 sélectionnés » ; les chiffres qui suivent portent sur la sélection. -->
        <span class="state">{blockReason ?? (selectionActive ? `${agg.count} sélectionné${agg.count > 1 ? "s" : ""}` : agg.readyCount === agg.count ? `${agg.count} fichier${agg.count > 1 ? "s" : ""} prêt${agg.count > 1 ? "s" : ""}` : `${agg.count} fichier${agg.count > 1 ? "s" : ""} · ${agg.readyCount} prêt${agg.readyCount > 1 ? "s" : ""}`)}</span>
        <span class="sub">
          {#if analysingCount > 0}{analysingCount} en analyse{" · "}{/if}<!-- Même périmètre que l'estimation qui suit : les fichiers prêts. Sans fichier prêt, le poids de la liste. -->{formatSize(agg.readyCount > 0 ? agg.readyMb : agg.totalMb)}
          {#if est?.lowGain}
            <span title={est.sizeTitle}>→ gain faible probable</span>
          {:else if est?.sizeUnchanged}
            <span title={est.sizeTitle}>→ taille inchangée</span>
          {:else if est?.sizeLabel}
            <span title={est.sizeTitle}>→ {est.sizeLabel} estimés{#if estGainPct !== null}{" · "}{estGainPct >= 0 ? "−" : "+"}{Math.abs(estGainPct)} %{/if}</span>
          {/if}
        </span>
      {/if}
    {/if}
  </div>
  {/key}

  <!-- ══ CHIFFRES ══ -->
  {#if figures.length > 0}
    <dl class="sb-figs">
      {#each figures as f (f.label)}<div class:wide={f.wide} title={f.title}><dt>{f.label}</dt><dd>{f.value}</dd></div>{/each}
    </dl>
  {/if}

  <!-- ══ LOT, BILAN, À VOIR ══ -->
  <div class="sb-more">
    {#if mode === "encoding"}
      <Button variant="ghost" size="lg" onclick={() => void toggleBatchRun()} aria-expanded={renderView.shown}
        title={renderView.shown ? "Revenir à la file" : "Afficher le lot en cours : fichier en cours, activité et tableau du lot"}
        aria-label={renderView.shown ? "Voir la file" : "Voir le lot"}>
        <ListChecks class="ico" aria-hidden="true" /><span class="opt">{renderView.shown ? "Voir la file" : "Voir le lot"}</span>
      </Button>
    {:else if mode === "extracting"}
      <Button variant="ghost" size="lg" onclick={() => encoder.showExtractionPanel()} title="Afficher la fenêtre d'extraction" aria-label="Détails de l'extraction">
        <PanelRightOpen class="ico" aria-hidden="true" /><span class="opt">Détails</span>
      </Button>
    {:else if s && (mode === "idle" || (mode === "summary" && !summaryFirst))}
      <!-- Au repos : le bilan du lot précédent reste à un clic. -->
      <Button variant="ghost" size="lg" onclick={() => void toggleBatchSummary()} aria-expanded={batchSummaryUi.opened}
        title={batchSummaryUi.opened ? "Revenir à la file" : mode === "idle" ? "Bilan du lot précédent (résultats, vérification, qualité, rapport)" : "Bilan du lot (résultats, vérification, qualité, rapport)"}
        aria-label={batchSummaryUi.opened ? "Voir la file" : mode === "idle" ? "Voir le dernier bilan" : "Voir le bilan"}>
        <ListChecks class="ico" aria-hidden="true" /><span class="opt">{batchSummaryUi.opened ? "Voir la file" : mode === "idle" ? "Dernier bilan" : "Voir le bilan"}</span>
      </Button>
    {/if}
    {#if mode === "summary" && doneCount > 0}
      <Button variant="ghost" size="lg" onclick={() => encoder.clearDone()}
        title="Retirer de la file les fichiers terminés (annulable)"
        aria-label="Vider les terminés : retirer {doneCount} fichier{doneCount > 1 ? 's' : ''} terminé{doneCount > 1 ? 's' : ''} de la liste">
        <ListX class="ico" aria-hidden="true" /><span class="opt">Vider les terminés</span>
      </Button>
    {/if}
    <DockAlerts failures={errorItems} onshow={(path) => inspector.showFileInfos(path)} />
  </div>

  <!-- ══ COMMANDES : tout à droite ; l'action principale est la seule en accent ══ -->
  <div class="sb-run" data-tour="run" role="group" aria-label="Commandes du lot">
    {#if mode === "review"}
      <!-- Revue : le lancement se confirme ici, au même endroit que le clic qui a ouvert la revue ; l'abandon est dans
           le bandeau de la revue (et Échap). -->
      {@const l = startRecapUi.launcher}
      <Button variant="primary" size="lg" disabled={!l || l.disabled} title={withShortcut("Lancer l'encodage", "start-encoding")}
        onclick={deliberate(() => l?.run())}>
        <Play class="ico" fill="currentColor" stroke="none" /><span>{l?.label ?? "Lancer"}</span>
      </Button>
    {:else if encoder.encoding}
      <Button variant={encoder.paused ? "primary" : "default"} size="lg" aria-label={encoder.paused ? "Reprendre" : "Pause"}
        title={withShortcut(encoder.paused ? "Reprendre l'encodage" : "Mettre en pause", "pause-resume")}
        onclick={deliberate(() => void (encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding()))}>
        {#if encoder.paused}<Play class="ico" /><span>Reprendre</span>{:else}<Pause class="ico" /><span>Pause</span>{/if}
      </Button>
      <Button variant="ghost" size="lg" title="Annuler l'encodage" onclick={() => void confirmCancelEncoding()}>
        <X class="ico" /><span>Annuler</span>
      </Button>
      {#if hasNextFile}
        <Button variant="ghost" size="lg" class="sb-ico" aria-label="Suivant" disabled={encoder.paused}
          title={encoder.paused ? "Reprenez l'encodage pour passer au fichier suivant" : "Ignorer ce fichier et passer au suivant"}
          onclick={() => encoder.skipEncoding()}>
          <SkipForward class="ico" />
        </Button>
      {/if}
    {:else if encoder.extractingSubs}
      <Button variant="default" size="lg" aria-label={extractPaused ? "Reprendre l'extraction" : "Mettre l'extraction en pause"}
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
      <Button variant="primary" size="lg" title={withShortcut(retryTitle(retryC), "start-encoding")} onclick={() => encoder.retryFailed()}>
        <RotateCcw class="ico" /><span>Réessayer {failedCount} {onlySkipped ? "ignoré" : "échec"}{failedCount > 1 ? "s" : ""}</span>
      </Button>
    {:else if resumeMode}
      <Button variant="primary" size="lg" title={withShortcut("Relancer les fichiers annulés", "start-encoding")} onclick={() => void encoder.encodeMany(cancelledPaths)}>
        <RotateCcw class="ico" /><span>Relancer {cancelledPaths.length} annulé{cancelledPaths.length > 1 ? "s" : ""}</span>
      </Button>
    {:else if summaryFirst}
      <Button size="lg" onclick={() => void toggleBatchSummary()} aria-expanded={batchSummaryUi.opened}
        title={batchSummaryUi.opened ? "Revenir à la file" : "Bilan du lot : résultats, vérification, qualité, rapport"}>
        <ListChecks class="ico" aria-hidden="true" /><span>{batchSummaryUi.opened ? "Voir la file" : "Voir le bilan"}</span>
      </Button>
    {:else}
      <Button variant="primary" size="lg" data-tour="encode" disabled={!canEncode}
        title={canEncode ? `${withShortcut(encoder.startRecapAuto ? `Ouvre la revue (${encodeTargetCount} fichier${encodeTargetCount > 1 ? "s" : ""}) ; rien n'est encodé avant votre accord` : `Lancer (${encodeTargetCount})`, "start-encoding")}\n${destLine}` : (blockReason ?? "Aucun fichier prêt à encoder")}
        onclick={() => encoder.startEncoding()}>
        <Play class="ico" fill="currentColor" stroke="none" />
        <!-- La revue s'ouvre d'abord : le bouton l'annonce ; celui de la revue, au même endroit, lance vraiment. -->
        <span>{#if encoder.startRecapAuto}Vérifier et lancer…{:else}Lancer{#if encodeTargetCount > 0}&nbsp;<Num value={encodeTargetCount} instant /> fichier{encodeTargetCount > 1 ? "s" : ""}{/if}{/if}</span>
      </Button>
    {/if}
  </div>
</div>

<style>
  /* Barre du bas : remplit la hauteur (fixe, --statusbar-h) du bandeau .progress-dock. */
  .sb {
    flex: 1 1 0; min-width: 0; align-self: stretch; position: relative; container-type: inline-size;
    display: flex; align-items: center; gap: var(--sp-7); padding: 0 var(--sp-6) 0 var(--sp-6);
    font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap;
  }
  .sb :global(.ico) { width: 16px; height: 16px; flex-shrink: 0; }
  .sb :global(.btn) { flex: none; }

  /* Avancement : posé sur le filet du haut. */
  .sb-line { position: absolute; top: -1px; left: 0; right: 0; }
  .sb-line :global(.segbar) { height: 4px; border-radius: 0; }

  .sb-main { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); overflow: hidden; }
  .state { flex: none; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 400; }
  .sb-main :global(.btn.sb-name) { flex: 0 1 auto; min-width: 0; padding: 0 var(--sp-3); margin-left: calc(-1 * var(--sp-3)); }

  /* Témoin : opacité 1 ↔ 0,55 sur 2 s pendant le travail (seule l'opacité bouge) ; fixe sinon. */
  .sb-dot { flex: none; width: 8px; height: 8px; border-radius: var(--radius-full); background: var(--color-subtext2); }
  .sb-dot--run { background: var(--color-accent-fill); }
  .sb-dot--ok { background: var(--color-success); }
  .sb-dot--warn { background: var(--color-warning); }
  .sb-dot--err { background: var(--color-danger); }
  .sb-dot--live { animation: sb-breathe calc(2s * var(--motion-scale, 1)) ease-in-out infinite; }
  :global(html:is([data-motion="reduced"], [data-motion="none"])) .sb-dot--live { animation: none; }
  @keyframes sb-breathe { 50% { opacity: 0.55; } }

  .sb-figs { flex: none; display: flex; gap: var(--sp-7); margin: 0; }
  .sb-figs dd { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }

  .sb-more, .sb-run { flex: none; display: flex; align-items: center; gap: var(--sp-3); }
  .sb-more:empty { display: none; }
  .sb-more { margin-right: calc(-1 * var(--sp-5)); }
  .sb-run :global(.btn.sb-ico) { width: var(--ctl-h-lg); padding: 0; }

  /* Réduction progressive : on retire d'abord le moins important. */
  @container (max-width: 1180px) {
    .sb-figs, .sb { gap: var(--sp-6); }
    .sb-more { margin-right: 0; }
    .sb-figs .wide, .opt { display: none; }
  }
</style>
