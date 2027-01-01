<!--
  FileTile — cellule de la vue GRILLE de la file (trame jointive, filets de 1 px). Un <Button> (pas de div cliquable) :
    vignette 16:9 (vraie image, via le store `thumbnails` → commande `generate_thumbnail`, demandée à l'apparition
    de la cellule ; barre de progression posée dessus pendant l'encodage), trois lignes (maquette L1-04) :
      nom de sortie ; tailles « 1,35 Go → ≈ 606 Mo » ; état à gauche (« Prêt », ou le MÊME signal que la ligne de liste :
      pickStatusSignal — erreur, vérification, préréglage manquant… —, progression, ignoré…) et gain calé à droite.
    Sous ces trois lignes : les langues conservées (absentes de la maquette, gardées à la demande).
    États portés par la cellule, comme une ligne de liste : teinte --row-selected + trait d'accent en haut (sélection,
    encodage), anneau de focus (curseur clavier), liseré gauche de la couleur d'état (erreur, alerte).
  Clic, Ctrl/Maj+clic, double-clic, menu contextuel : gestionnaires de FileTable, les MÊMES que pour les lignes.
-->
<script lang="ts">
  import { episodeMark, tileTitle } from "#lib/fileTable/middleTrim";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { Captions, Check, ImageOff, Volume2 } from "@lucide/svelte";
  import { isStateSelectable } from "#lib/fileTable/selection";
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { thumbnails } from "#lib/stores/app/thumbnails.svelte";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import { thumbAt, tileMeta } from "#lib/fileTable/gridModel";
  import { formatSize } from "#lib/utils";
  import { getStatusLabel } from "#lib/fileTable/statusView";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { clock } from "#lib/encoding/batchTimeline";
  import { sizeDeltaText, sizeGuardTooltip, VIDEO_KEPT_LABEL } from "#lib/stores/encoding/sizeGuard";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { pickStatusSignal, signalReplacesStatusText } from "#lib/fileTable/rowSignals";
  import { getCodecBadge, getCopyWarning } from "#lib/fileTable/statusView";
  import { fileFailure } from "#lib/stores/encoding/analysisError";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { activeLangs, effectiveLangs } from "#lib/fileTable/langs";
  import { codecShortLabel, langChips, removedByLabel } from "#lib/fileTable/rowSignals";
  import { queueLayout } from "#lib/stores/app/queueLayout.svelte";
  import { posters } from "#lib/stores/app/posters.svelte";
  import { workTmdbRef } from "#lib/fileTable/posterModel";
  import { durationClock, episodeTitleOf, langSummaryLabel, resolutionCell } from "#lib/fileTable/rowModel";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { estimateTitle, formatGain } from "#lib/fileTable/outputEstimate";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";

  type Props = {
    file: AppFile;
    isCurrentEncoding: boolean;
    isPending: boolean;
    isFocused: boolean;
    /** Seule tuile atteinte par Tab ; les flèches déplacent ensuite le focus. */
    tabStop?: boolean;
    /** Disposition de la cellule : carte (image à gauche, défaut) ou vignette (image au-dessus). */
    variant?: "cards" | "tiles";
    /** File groupée par œuvre : le titre est dans l'en-tête du bloc, le nom part de l'épisode. */
    workGrouped?: boolean;
    onclick: (e: MouseEvent, file: AppFile) => void;
    ondblclick: (e: MouseEvent, file: AppFile) => void;
    oncontextmenu: (e: MouseEvent, file: AppFile) => void;
  };
  let { file, isCurrentEncoding, isPending, isFocused, tabStop = false, variant = "cards", workGrouped = false, onclick, ondblclick, oncontextmenu }: Props = $props();

  const selected = $derived(
    encoder.selectedForEncoding.has(file.path) || encoder.selectedForState.has(file.path) || encoder.selectedForExtraction.has(file.path),
  );
  const selectable = $derived(file.status === "ready" || isStateSelectable(file));
  const inSelMode = $derived(encoder.encodeSelectionMode || encoder.extractSelectionMode);
  const thumb = $derived(thumbnails.get(file.path));
  // Image « Affiche 2:3 » (Affichage de la file) : affiche TMDB de l'œuvre, la capture en repli (œuvre non identifiée,
  // fiche sans affiche, image qui ne charge pas).
  const posterRef = $derived(queueLayout.display.tileImage === "poster" ? workTmdbRef([file]) : null);
  const poster = $derived(posterRef ? posters.get(posterRef) : undefined);
  let failedPoster = $state<string | null>(null);
  const posterUrl = $derived(poster?.status === "ok" && poster.url !== failedPoster ? poster.url : null);
  $effect(() => { if (posterRef) posters.request(posterRef); });
  /** Badges facultatifs posés sur l'image (résolution, codec) : masqués par défaut, affichés par les jetons data-qd. */
  /** Résolution lue sur la piste vidéo (comme la colonne Résolution de la liste), pas dans le nom. */
  const resBadge = $derived.by(() => { const r = resolutionCell(file); return r === "—" ? "" : r; });
  const codecBadgeText = $derived.by(() => { const c = codecShortLabel(file); return c === "—" ? "" : c; });
  const analysed = $derived(file.status !== "pending" && file.status !== "analysing");
  /** Fichier prêt : taille de sortie estimée (« 1,7 Go → ≈ 0,8 Go »), détail et base de calcul dans l'infobulle. */
  const estimate = $derived(fileEstimates.forFile(file));
  const name = $derived(file.output_name + file.output_ext);
  /** Bande : repère du fichier en tête, le reste dessous (le nom complet est dans l'infobulle). */
  const title = $derived(tileTitle(name, file.cleaned?.season_episode, workGrouped, episodeTitleOf(file.filename, file.cleaned)));
  const mark = $derived(episodeMark(file.cleaned?.season_episode));
  const meta = $derived(tileMeta({ ...file, duration_secs: 0 }, true));
  /** Durée du fichier en horloge (« 23:40 », « 1:05:12 ») pour le badge de l'image. */
  const durationBadge = $derived(durationClock(file.duration_secs));
  /** Prêt avec estimation : ligne « Prêt … ≈ −55 % » (même lecture que la colonne État de la liste). */
  const readyGain = $derived(file.status === "ready" && !isPending && estimate?.kind === "encode" ? formatGain(estimate.gainPct) : null);
  /** Terminé sans alerte : gain réel, sorti de l'état pour s'aligner sur les gains estimés. */
  const doneGain = $derived.by(() => {
    if (file.status !== "done" || !file.result || file.result.size_guard?.video_kept || shownSignal) return null;
    const g = sizeDeltaText(file.result.original_mb, file.result.encoded_mb);
    return g === "—" ? null : g;
  });

  // Signal d'alerte : même calcul et même priorité que la ligne de liste (FileListRow).
  const settings = $derived(encoder.fileSettings(file));
  const copyWarn = $derived(getCopyWarning(file, settings.videoMode, appearance.codecAlert, settings.videoCodec));
  const presetCell = $derived(filePresetCell(encoder.filePresetState(file), "", null));
  const signal = $derived(
    pickStatusSignal({
      status: file.status,
      failure: fileFailure(file),
      verify: file.result?.verify,
      presetMissing: presetCell.missing,
      presetMissingMessage: presetCell.title,
      copyWarn,
      codecBadge: getCodecBadge(file, settings),
      trackWarning: null,
    }),
  );
  const shownSignal = $derived(signal && signalReplacesStatusText(file, isCurrentEncoding) ? signal : null);

  // Fin d'encodage vue en direct (« encoding » → « done ») : même animation que la ligne de liste (app.css, .anim-done-*).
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

  /** État à afficher : seulement quand il y a quelque chose à dire (un fichier prêt montre sa méta à la place). */
  const badge = $derived.by((): { tone: "danger" | "warn" | "success" | "muted" | "run"; text: string; title?: string } | null => {
    if (isCurrentEncoding && encoder.progress) return { tone: "run", text: `${encoder.paused ? "En pause" : "Encodage"} · ${Math.round(encoder.progress.percent)} %` };
    if (shownSignal) return { tone: shownSignal.tone === "danger" ? "danger" : "warn", text: shownSignal.label, title: shownSignal.message };
    if (file.status === "error") return { tone: "danger", text: "Erreur" };
    if (file.status === "done" && file.result) {
      const hit = file.result.size_guard;
      if (hit?.video_kept) return { tone: "muted", text: VIDEO_KEPT_LABEL, title: sizeGuardTooltip(hit) };
      const g = sizeDeltaText(file.result.original_mb, file.result.encoded_mb);
      return { tone: "success", text: g === "—" ? "Terminé" : `${g} · terminé` };
    }
    if (file.status === "skipped" || file.status === "cancelled") return { tone: "warn", text: getStatusLabel(file.status, false, false) };
    if (file.status === "analysing") return { tone: "muted", text: "Analyse…" };
    if (isPending || file.status === "queued") {
      // Heure prévue dans le lot en cours (même calcul que la frise du lot).
      const eta = batchRun.eta.get(file.path);
      return { tone: "muted", text: eta !== undefined && !encoder.paused ? `En file · vers ${clock(eta)}` : "En file" };
    }
    return null;
  });
  /**
   * Liseré gauche : comme la teinte de la ligne de liste. Erreur et autres signaux : toujours ; alerte codec (copie
   * conseillée, HDR perdu) : seulement si le réglage d'alerte demande la teinte (« badge seulement » = aucun liseré).
   */
  const edge = $derived.by((): "danger" | "warn" | null => {
    if (shownSignal) {
      if (shownSignal.kind === "copyWarning") return copyWarn?.tint ? "warn" : null;
      return shownSignal.tone === "danger" ? "danger" : "warn";
    }
    return file.status === "error" ? "danger" : null;
  });
  // Langues conservées (audio, sous-titres) : même calcul que les pastilles de la ligne de liste (« fre +2 »).
  function langBadge(type: "audio" | "subtitle") {
    const all = effectiveLangs(file, type, encoder.audioOverrides, encoder.subOverrides);
    const sel = type === "audio" ? (encoder.audioSelFor(file)) : (encoder.subSelFor(file));
    const overrides = type === "audio" ? encoder.audioOverrides[file.path] : encoder.subOverrides[file.path];
    const kept = activeLangs(file, type, sel, overrides, encoder.trackEdits[file.path]);
    const rule = encoder.ruleSelFor(file);
    const manual = (type === "audio" ? encoder.fileSelAudio : encoder.fileSelSubs).has(file.path) || !!encoder.trackEdits[file.path];
    const removedBy = removedByLabel({ manual, ruleIndex: rule.ruleIndex, ruled: !!(type === "audio" ? rule.audio : rule.subs) });
    return langChips(all, { excluded: all.filter((l) => !kept.has(l)), capacity: 1, noun: type === "audio" ? "audio" : "sous-titre", removedBy });
  }
  const audioB = $derived(analysed ? langBadge("audio") : null);
  const subsB = $derived(analysed ? langBadge("subtitle") : null);
  /** Tailles comme la colonne Taille de la liste : sans décimale sous 1 Go (« 1,35 Go → ≈ 606 Mo »). */
  const sizeFrom = $derived(estimate?.kind === "encode" ? formatSize(estimate.sourceMb, 0) : file.size_mb > 0 ? formatSize(file.size_mb, 0) : "");

  /** Bande : « 237 → ≈ 193 Mo » (unité écrite une fois si c'est la même). `long` : la source cède la place en case étroite. */
  const sizes = $derived.by(() => {
    const to = estimate?.kind === "encode" ? formatSize(estimate.expectedMb, 0) : doneGain && file.result ? formatSize(file.result.encoded_mb, 0) : null;
    if (!to) return null;
    const unit = to.slice(-3);
    const from = sizeFrom || formatSize(file.result?.original_mb ?? file.size_mb, 0);
    const same = from.endsWith(unit);
    return { from: same ? from.slice(0, -unit.length) : from, to: estimate?.kind === "encode" ? `≈\u00a0${to}` : to, long: !same };
  });

  const percent = $derived(isCurrentEncoding && encoder.progress ? Math.max(0, Math.min(100, encoder.progress.percent)) : null);

  /** Une image est affichée (affiche ou capture) : sinon le texte posé dessus reprend les couleurs du fond. */
  const hasImage = $derived(!!posterUrl || thumb?.status === "ok");
  const failure = $derived(fileFailure(file));
  /** Barre d'une vignette : avancement pendant l'encodage, part de la taille source restante une fois terminé ; rien avant. */
  const barPart = $derived.by((): number | null => {
    if (percent !== null) return percent / 100;
    return doneGain && file.result && file.result.original_mb > 0 ? Math.min(1, file.result.encoded_mb / file.result.original_mb) : null;
  });

  /** Demande la vignette quand la tuile entre à l'écran (fichier analysé) ; annule si elle en sort avant son tour. */
  function visible(node: HTMLElement) {
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) {
          if (analysed) thumbnails.request(file.path, thumbAt(file.duration_secs));
        } else if (thumbnails.get(file.path)?.status === "loading") {
          thumbnails.cancel(file.path);
        }
      }
    }, { rootMargin: "200px" });
    io.observe(node);
    return { destroy: () => io.disconnect() };
  }
</script>

<Button
  variant="ghost"
  class="tile {variant === 'tiles' ? 'tile--v' : 'tile--band'} {selected ? 'tile--sel' : ''} {isFocused ? 'tile--focus' : ''} {isCurrentEncoding ? 'tile--run' : ''} {justDone ? 'tile--done' : ''} {rowFlash.has(file.path) ? 'tile--hit' : ''} {isCurrentEncoding && encoder.paused ? 'tile--paused' : ''} {edge ? `tile--edge-${edge}` : ''}"
  data-file-path={file.path}
  tabindex={tabStop ? 0 : -1}
  aria-pressed={selected}
  title={name}
  onclick={(e) => onclick(e, file)}
  ondblclick={(e) => ondblclick(e, file)}
  oncontextmenu={(e) => oncontextmenu(e, file)}
>
  <span class={["tile-img", !hasImage && "tile-img--none"]} use:visible>
    {#if posterUrl}
      <img use:fadeIn src={posterUrl} alt="" draggable="false" loading="lazy" onerror={() => (failedPoster = posterUrl)} />
    {:else if thumb?.status === "ok"}
      <img use:fadeIn class:tile-veiled={spoilerGuard.blur} src={thumb.src} alt="" draggable="false" />
    {:else if thumb?.status === "error"}
      {#if variant === "tiles"}<!-- le repère est déjà posé sur l'image -->{:else if mark}<span class="tile-mark" aria-hidden="true">{mark}</span>{:else}<ImageOff class="tile-ph" aria-hidden="true" />{/if}
    {:else if thumb?.status === "loading"}
      <Loader size={14} stroke={2} color="var(--color-subtext)" />
    {/if}
    {#if selectable}
      <!-- Case de sélection dans le coin de l'image : au survol hors sélection (un clic dessus entre en sélection, comme
           Ctrl+clic), toujours visible en sélection. -->
      <span class="tile-check {inSelMode ? '' : 'tile-check--idle'} {selected ? 'tile-check--on' : ''}" data-sel-box title={inSelMode ? undefined : "Sélectionner"} aria-hidden="true">
        {#if selected}<Check class="tile-check-ico" />{/if}
      </span>
    {/if}
    {#if (resBadge || codecBadgeText) && percent === null}
      <span class="tile-badges">
        {#if resBadge}<span class="tile-badge tile-badge--res"><span class="sr-only">Résolution </span>{resBadge}</span>{/if}
        {#if codecBadgeText}<span class="tile-badge tile-badge--codec"><span class="sr-only">Codec </span>{codecBadgeText}</span>{/if}
      </span>
    {/if}
    {#if durationBadge && (percent === null || variant === "tiles")}
      <span class="tile-dur"><span class="sr-only">Durée </span>{durationBadge}</span>
    {/if}
    {#if variant === "tiles"}
      <span class="tile-ov">
        <span class="tile-head">{title.head}</span>
        <span class="tile-sub">{title.sub || "\u00a0"}</span>
      </span>
      {#if badge}
        <span class="tile-state tile-pill {inSelMode && selectable ? 'tile-pill--shift' : ''} {justDone && badge.tone === 'success' ? 'anim-done-in' : ''}" title={badge.title}>
          <span class="tile-dot tile-state--{badge.tone}" aria-hidden="true"></span>
          <span class="tile-state-text">{doneGain ? "Terminé" : badge.text}</span>
        </span>
      {/if}
    {:else if percent !== null}
      <span class="tile-prog" role="progressbar" aria-label="Encodage" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(percent)}>
        <span class="tile-prog-fill progress-fill" style:transform="scaleX({percent / 100})"></span>
      </span>
    {/if}
  </span>
  {#if variant === "cards"}
  <!-- Bande (maquette du 2027-01-01) : repère, sous-titre, tailles et gain, état et langues. -->
  <span class="tile-body">
    <span class="tile-top">
      <span class="tile-head">{title.head}</span>
      <span class="tile-sub">{title.sub || "\u00a0"}</span>
    </span>
    <span class="tile-meta tile-meta--size">
      <span class="tile-info" title={estimate ? estimateTitle(estimate) : undefined}>
        {#if sizes}<span class={["tile-from", sizes.long && "tile-from--long"]}>{sizes.from}<span class="tile-size-arrow" aria-hidden="true">→</span></span><span class="sr-only">, sortie </span>{sizes.to}{:else}{sizeFrom || "\u00a0"}{/if}
      </span>
      {#if readyGain}<span class="tile-size tile-gain"><span class="sr-only">gain estimé </span>≈&nbsp;{readyGain}</span>
      {:else if doneGain}<span class="tile-size tile-gain tile-state--success">{doneGain}</span>{/if}
    </span>
    <span class="tile-meta tile-meta--state">
      <span class="tile-state tile-state--{badge?.tone ?? 'ready'} {justDone && badge?.tone === 'success' ? 'anim-done-in' : ''}" title={badge?.title}>
        <span class="tile-dot" aria-hidden="true"></span>
        <span class="tile-state-text">{doneGain ? "Terminé" : badge ? badge.text : file.status === "ready" ? `Prêt${estimate?.kind === "copy" ? " · copie" : ""}` : meta.info || "\u00a0"}</span>
      </span>
    {#if audioB && subsB && (!audioB.empty || !subsB.empty)}
      <span class="tile-langs">
        <span class="tile-lang" title={audioB.title}><Volume2 class="ico-sm" aria-hidden="true" /><span class="sr-only">Audio : </span><span class:tile-lang--off={!audioB.empty && audioB.chips[0].excluded}>{audioB.empty ? "—" : langSummaryLabel(audioB)}</span></span>
        <span class="tile-lang" title={subsB.title}><Captions class="ico-sm" aria-hidden="true" /><span class="sr-only">Sous-titres : </span><span class:tile-lang--off={!subsB.empty && subsB.chips[0].excluded}>{subsB.empty ? "—" : langSummaryLabel(subsB)}</span></span>
      </span>
    {/if}
    </span>
  </span>
  {:else}
  <!-- Vignette (maquette du 2027-01-01) : l'image porte le repère et l'état ; dessous, barre (avancement, puis taille finale), tailles et gain, format et langues. -->
  <span class={["tile-bar", barPart === null && "tile-bar--none"]} role={percent !== null ? "progressbar" : undefined} aria-label={percent !== null ? "Encodage" : undefined} aria-valuemin={percent !== null ? 0 : undefined} aria-valuemax={percent !== null ? 100 : undefined} aria-valuenow={percent !== null ? Math.round(percent) : undefined}>
    <span class={["tile-bar-fill", percent !== null ? "tile-bar-fill--run progress-fill" : "tile-bar-fill--done"]} style:transform="scaleX({barPart ?? 0})"></span>
  </span>
  <span class="tile-body">
    <span class="tile-meta tile-meta--size">
      {#if failure}
        <span class="tile-info tile-fail" title={failure.detail || failure.short}>{failure.short}</span>
      {:else}
        <span class="tile-info" title={estimate ? estimateTitle(estimate) : undefined}>
          {#if sizes}<span class={["tile-from", sizes.long && "tile-from--long"]}>{sizes.from}<span class="tile-size-arrow" aria-hidden="true">→</span></span><span class="sr-only">, sortie </span>{sizes.to}{:else}{sizeFrom || "\u00a0"}{/if}
        </span>
        {#if readyGain}<span class="tile-size tile-gain"><span class="sr-only">gain estimé </span>≈&nbsp;{readyGain}</span>
        {:else if doneGain}<span class="tile-size tile-gain tile-state--success">{doneGain}</span>
        {:else if file.status === "ready" && estimate?.kind === "copy"}<span class="tile-size">copie</span>{/if}
      {/if}
    </span>
    <span class="tile-meta">
      <span class="tile-info">{[resBadge, codecBadgeText].filter(Boolean).join(" · ") || "\u00a0"}</span>
    {#if audioB && subsB && (!audioB.empty || !subsB.empty)}
      <span class="tile-langs">
        <span class="tile-lang" title={audioB.title}><Volume2 class="ico-sm" aria-hidden="true" /><span class="sr-only">Audio : </span><span class:tile-lang--off={!audioB.empty && audioB.chips[0].excluded}>{audioB.empty ? "—" : langSummaryLabel(audioB)}</span></span>
        <span class="tile-lang" title={subsB.title}><Captions class="ico-sm" aria-hidden="true" /><span class="sr-only">Sous-titres : </span><span class:tile-lang--off={!subsB.empty && subsB.chips[0].excluded}>{subsB.empty ? "—" : langSummaryLabel(subsB)}</span></span>
      </span>
    {/if}
    </span>
  </span>
  {/if}
</Button>

<style>
  /* Cellule : aucune bordure au repos (bande : voir plus bas). Survol, sélection et focus se dessinent sur
     une plaque arrondie (::before, rayon du réglage « Arrondi des coins ») ; seule la cellule active (sélectionnée, en
     cours) prend une bordure. `isolation` garde la plaque sous le contenu. */
  :global(.btn.tile) {
    display: grid; grid-template-columns: calc(var(--cell-thumb, 96px) * var(--grid-k, 1)) minmax(0, 1fr); align-items: center; gap: var(--sp-5);
    width: 100%; height: auto; min-height: 0; padding: var(--sp-5) var(--sp-6) var(--sp-5) var(--sp-5);
    border: 0; border-radius: 0;
    text-align: left; font-weight: 400; position: relative; isolation: isolate;
  }
  /* Bande : carte à contour, image sur toute la hauteur à gauche, quatre lignes à droite. */
  :global(.btn.tile.tile--band) {
    grid-template-columns: 37% minmax(0, 1fr); align-items: stretch; gap: 0; padding: 0; overflow: hidden;
    height: calc(var(--cell-thumb, 96px) * var(--grid-k, 1));
    border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-layer-1);
  }
  :global(.btn.tile:is(.tile--band, .tile--v):is(.tile--sel, .tile--run)) { border-color: var(--color-accent); }
  :global(.btn.tile.tile--focus) { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  :global(.btn.tile.tile--band) .tile-img { height: 100%; aspect-ratio: auto; border-radius: 0; }
  :global(.btn.tile.tile--band) .tile-body { justify-content: space-between; padding: var(--sp-4) var(--sp-5); line-height: 1.35; }
  :global(.btn.tile.tile--band) .tile-langs { flex: none; margin-left: auto; gap: var(--sp-4); }
  .tile-body { container-type: inline-size; }
  @container (max-width: 175px) { .tile-from--long { display: none; } }
  .tile-top { display: flex; flex-direction: column; min-width: 0; }
  .tile-head, .tile-sub { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tile-head { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .tile-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  :global(.btn.tile.tile--band) .tile-meta--size { gap: var(--sp-3); }
  .tile-gain { font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .tile-gain.tile-state--success { color: var(--color-success); }
  .tile-dot { flex: none; width: 8px; height: 8px; border-radius: var(--radius-full); background: currentColor; }
  .tile-state--ready { color: var(--color-text); }
  .tile-state--ready .tile-dot { background: var(--color-subtext2); }
  /* Image absente : repère de l'épisode sur un fond visible. */
  .tile-mark { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; color: var(--color-subtext); }
  /* Vignette : carte à contour, image pleine largeur au-dessus, barre de taille puis deux lignes dessous. */
  :global(.btn.tile.tile--v) {
    grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 4px auto; align-items: stretch; gap: 0; padding: 0; overflow: hidden;
    border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-layer-1);
  }
  :global(.btn.tile.tile--v) .tile-img { border-radius: 0; }
  :global(.btn.tile.tile--v) .tile-body { padding: var(--sp-4) var(--sp-5); gap: var(--sp-2); }
  :global(.btn.tile.tile--v) .tile-langs { flex: none; margin-left: auto; gap: var(--sp-4); }
  /* Même hauteur avec ou sans gain affiché (le gain est écrit plus grand). */
  :global(.btn.tile.tile--v) .tile-meta--size { min-height: calc(var(--fs-body) * 1.6); }
  :global(.btn.tile.tile--v) .tile-meta--size .tile-info { color: var(--color-text); }
  .tile-bar { display: block; height: 4px; overflow: hidden; background: var(--color-track); }
  /* Place gardée avant le lancement : rien ne bouge quand la barre apparaît. */
  .tile-bar--none { background: none; }
  .tile-bar-fill { display: block; width: 100%; height: 100%; transform-origin: left; background: var(--color-accent-fill); }
  .tile-bar-fill--done { background: var(--color-success); }
  :global(.btn.tile--paused) .tile-bar-fill--run { background: var(--color-warning); }
  /* Repère et sous-titre posés sur l'image : dégradé sombre et texte clair dans les deux modes (jetons du lecteur). */
  .tile-ov {
    position: absolute; inset: auto 0 0; display: flex; flex-direction: column; padding: var(--sp-7) var(--sp-5) var(--sp-3);
    background: var(--player-caption); line-height: 1.3;
  }
  .tile-ov .tile-head { font-size: var(--fs-subtitle); color: var(--player-fg); }
  .tile-ov .tile-sub { color: var(--player-fg); }
  .tile-img--none .tile-ov { background: none; }
  .tile-img--none .tile-head { color: var(--color-text); }
  .tile-img--none .tile-sub { color: var(--color-subtext); }
  /* État : pastille en haut à gauche, décalée quand la case de sélection s'affiche. */
  .tile-pill {
    position: absolute; top: var(--sp-3); left: var(--sp-3); max-width: 65%; box-sizing: border-box; padding: var(--sp-1) var(--sp-3);
    border-radius: var(--radius-sm); background: var(--color-layer-3); box-shadow: var(--sh-badge); font-size: var(--fs-2xs); color: var(--color-text);
  }
  .tile-pill--shift, :global(.btn.tile--v:is(:hover, :focus-visible):has(.tile-check)) .tile-pill { left: calc(var(--sp-3) * 2 + 16px); }
  :global(.btn.tile.tile--v) .tile-check { top: var(--sp-3); left: var(--sp-3); }
  :global(.btn.tile.tile--v) .tile-dur { top: var(--sp-3); right: var(--sp-3); bottom: auto; }
  :global(.btn.tile.tile--v) .tile-badges { top: calc(var(--sp-3) + 20px); right: var(--sp-3); left: auto; bottom: auto; }
  :global(.btn.tile:hover:not(:disabled)), :global(.btn.tile:not(:disabled):active) { background-image: none; }
  :global(.btn.tile::before) {
    content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  }
  :global(.btn.tile:hover:not(:disabled)::before) { background: var(--row-hover); }
  :global(.btn.tile--sel::before), :global(.btn.tile--run::before) { background: var(--row-selected); }
  /* Fin d'encodage : la plaque prend la teinte de succès qui s'efface (keyframes et garde-fous dans app.css). */
  /* Calques des teintes passagères (fin d'encodage, action groupée) : transparents au repos. */
  :global(.btn.tile::before) { background-image: linear-gradient(var(--hit-tint), var(--hit-tint)), linear-gradient(var(--done-tint), var(--done-tint)); }
  :global(.btn.tile--done::before) { animation: motion-done-tint calc(1200ms * var(--motion-scale, 1)) ease-out; }
  /* Action groupée : même voile d'accent que la ligne de liste (keyframes, style et garde-fous dans app.css). */
  :global(.btn.tile--hit::before) { animation: motion-row-hit var(--hit-duration, 1.8s) ease-out; }
  :global(html[data-m-hit="flash"] .btn.tile--hit::before) { animation-name: motion-row-hit-flash; animation-timing-function: linear; }
  :global(html[data-m-hit="solid"] .btn.tile--hit::before) { animation-name: motion-row-hit-solid; animation-timing-function: linear; }
  :global(html:is([data-m-hit="none"], [data-motion="none"]) .btn.tile--hit::before) { animation: none; }
  :global(html:is([data-m-progress="instant"], [data-motion="none"], [data-motion="reduced"]) .btn.tile--done::before) { animation: none; }
  /* Liseré d'état (erreur, alerte) : barre arrondie à gauche, dans la plaque, comme l'indicateur des menus latéraux. */
  :global(.btn.tile--edge-danger::after), :global(.btn.tile--edge-warn::after) {
    content: ""; position: absolute; left: 0; top: 0; bottom: 0; z-index: 1; width: 3px;
    background: var(--color-warning); pointer-events: none;
  }
  :global(.btn.tile--edge-danger::after) { background: var(--color-danger); }

  .tile-img {
    position: relative; display: flex; align-items: center; justify-content: center;
    aspect-ratio: 16 / 9; width: 100%; overflow: hidden;
    border-radius: var(--radius-sm); background: var(--color-track);
    color: var(--color-subtext);
  }
  .tile-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* Anti-spoil : même réglage de flou que le Rendu et l'inspecteur (spoilerGuard). */
  .tile-img img.tile-veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  /* Case de sélection : posée sur l'image (fond opaque + ombre de badge, lisible sur toute image). */
  .tile-check {
    position: absolute; top: var(--sp-2); left: var(--sp-2); z-index: 1;
    display: flex; align-items: center; justify-content: center; box-sizing: border-box;
    width: 16px; height: 16px; border-radius: 3px;
    border: 1px solid var(--color-control-stroke); background: var(--color-layer-3); box-shadow: var(--sh-badge);
    color: var(--color-on-accent);
  }
  .tile-check :global(.tile-check-ico) { width: 12px; height: 12px; }
  .tile-check--idle { visibility: hidden; }
  :global(.btn.tile:hover) .tile-check--idle, :global(.btn.tile:focus-visible) .tile-check--idle { visibility: visible; }
  .tile-check--idle:hover { border-color: var(--color-accent); }
  .tile-check--on { background: var(--color-accent-fill); border-color: var(--color-accent-fill); }
  @media (forced-colors: active) {
    .tile-check { border-color: ButtonText; }
    .tile-check--on { background: Highlight; border-color: Highlight; color: HighlightText; }
  }
  /* Durée : badge en bas à droite de l'image, fond opaque + ombre de badge (lisible sur toute image, les deux modes). */
  .tile-dur {
    position: absolute; right: var(--sp-2); bottom: var(--sp-2);
    padding: var(--sp-1) var(--sp-2); border-radius: 3px;
    background: var(--color-layer-3); box-shadow: var(--sh-badge);
    font-size: var(--fs-2xs); line-height: 1; color: var(--color-text); font-variant-numeric: tabular-nums;
  }
  .tile-img :global(.tile-ph) { width: 16px; height: 16px; }
  /* Badges facultatifs (résolution, codec) : en bas à gauche, même pastille que la durée. Masqués par défaut. */
  .tile-badges { position: absolute; left: var(--sp-2); bottom: var(--sp-2); display: flex; gap: var(--sp-1); }
  .tile-badge {
    display: none; padding: var(--sp-1) var(--sp-2); border-radius: 3px;
    background: var(--color-layer-3); box-shadow: var(--sh-badge);
    font-size: var(--fs-2xs); line-height: 1; color: var(--color-text); white-space: nowrap;
  }
  :global(html[data-qd~="badge-resolution-on"]) .tile-badge--res,
  :global(html[data-qd~="badge-codec-on"]) .tile-badge--codec { display: block; }
  :global(html[data-qd~="badge-duration-off"]) .tile-dur { display: none; }
  /* Affiche 2:3 : image en hauteur ; en cartes (image à gauche), plus étroite pour garder la hauteur de cellule. */
  :global(html[data-qd~="tile-poster"]) .tile-img { aspect-ratio: 2 / 3; }
  :global(html[data-qd~="tile-poster"] .btn.tile.tile--band) { grid-template-columns: calc(var(--cell-thumb, 96px) * var(--grid-k, 1) * 0.667) minmax(0, 1fr); }
  /* Espacement (Affichage de la file) : « Serré » réduit la marge intérieure des cellules (l'écart entre cellules est
     réglé par FileTable). */
  :global(html[data-qd~="gap-tight"] .btn.tile.tile--band) .tile-body { padding: var(--sp-3) var(--sp-4); }
  :global(html[data-qd~="gap-tight"] .btn.tile.tile--v) .tile-body { padding: var(--sp-3) var(--sp-4); }
  /* Infos sous l'image masquées par l'utilisateur. */
  :global(html[data-qd~="tile-size-off"]) .tile-meta--size,
  :global(html[data-qd~="tile-state-off"]) .tile-state,
  :global(html[data-qd~="tile-gain-off"]) .tile-size,
  :global(html[data-qd~="tile-langs-off"]) .tile-langs { display: none; }
  :global(html[data-qd~="tile-state-off"][data-qd~="tile-gain-off"]) .tile-meta--state { display: none; }
  /* Fichier en cours : jauge posée en bas de l'image, sur un fond opaque avec une ombre légère (lisible sur toute image). */
  .tile-prog {
    position: absolute; left: var(--sp-2); right: var(--sp-2); bottom: var(--sp-2); height: 4px;
    border-radius: 2px; background: var(--color-layer-3); box-shadow: var(--sh-badge); overflow: hidden;
  }
  .tile-prog-fill { background: var(--color-accent-fill); }  /* remplissage : .progress-fill (app.css) */
  :global(.btn.tile--paused) .tile-prog-fill { background: var(--color-warning); }

  .tile-body { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  /* Méta : état (ou infos) à gauche, tronqué si besoin, taille épinglée à droite, toujours visible. */
  .tile-meta { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .tile-info { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tile-size { flex: none; margin-left: auto; white-space: nowrap; }
  /* Sortie estimée : un cran au-dessus de la taille source (c'est le résultat attendu), flèche discrète. */
  .tile-size-arrow { margin: 0 var(--sp-2); }
  .tile-state { display: inline-flex; align-items: center; gap: var(--sp-2); flex: 1 1 auto; min-width: 0; }
  .tile-state-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tile-state :global(.ico-sm) { flex: none; }
  .tile-state--run { color: var(--color-accent); }
  .tile-state--success { color: var(--color-success); }
  .tile-state--danger { color: var(--color-danger); }
  .tile-state--warn { color: var(--color-warning); }
  .tile-state--muted { color: var(--color-subtext); }
  /* Langues conservées : audio puis sous-titres, comme les pastilles de la liste (« fre +2 »). */
  .tile-langs { display: flex; align-items: center; gap: var(--sp-5); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tile-lang { display: inline-flex; align-items: center; gap: var(--sp-2); min-width: 0; white-space: nowrap; }
  /* Langue retirée de la sortie : barrée ET atténuée. */
  .tile-lang--off { text-decoration: line-through; color: var(--color-subtext2); }
</style>
