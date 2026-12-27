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
  import { splitFromEpisode, splitMiddle } from "#lib/fileTable/middleTrim";
  import { fadeIn } from "#lib/actions/fadeIn";
  import { Captions, Check, CircleCheck, CircleX, ImageOff, TriangleAlert, Volume2 } from "@lucide/svelte";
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
  import { sizeDeltaText } from "#lib/stores/encoding/sizeGuard";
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
  import { episodeTitleOf, langSummaryLabel, resolutionCell } from "#lib/fileTable/rowModel";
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
    /** Titre dans les lignes › Épisode : une ligne sous le nom (réservée même vide, pour garder des cellules égales). */
    showEpisodeTitle?: boolean;
    onclick: (e: MouseEvent, file: AppFile) => void;
    ondblclick: (e: MouseEvent, file: AppFile) => void;
    oncontextmenu: (e: MouseEvent, file: AppFile) => void;
  };
  let { file, isCurrentEncoding, isPending, isFocused, tabStop = false, variant = "cards", workGrouped = false, showEpisodeTitle = false, onclick, ondblclick, oncontextmenu }: Props = $props();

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
  // Coupé au milieu : la tête (titre) cède la place en premier, la fin du nom (épisode, langue…) reste lisible.
  // Groupée par œuvre : nom à partir de l'épisode, une seule coupe (à droite), extension visible.
  const nameParts = $derived(workGrouped ? splitFromEpisode(name, file.cleaned?.season_episode) : splitMiddle(name, file.cleaned?.season_episode));
  const fromEpisode = $derived(workGrouped && !name.startsWith(nameParts.head));
  // Le nom affiché commence par l'épisode (coupé dessus, ou nom qui commence déjà par lui) : ne pas le répéter en méta.
  const leadsWithEpisode = $derived(
    workGrouped && nameParts.head.toLowerCase().startsWith((file.cleaned?.season_episode ?? "").trim().toLowerCase() || "\u0000"),
  );
  // La durée est posée en badge sur l'image (« 23:40 ») : la méta ne la répète pas.
  const meta = $derived(tileMeta({ ...file, duration_secs: 0 }, leadsWithEpisode));
  /** Durée du fichier en horloge (« 23:40 », « 1:05:12 ») pour le badge de l'image. */
  const durationClock = $derived.by(() => {
    const t = Math.round(file.duration_secs);
    if (!(t > 0)) return "";
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  });
  /** Prêt avec estimation : ligne « Prêt … ≈ −55 % » (même lecture que la colonne État de la liste). */
  const readyGain = $derived(file.status === "ready" && !isPending && estimate?.kind === "encode" ? formatGain(estimate.gainPct) : null);
  const epTitle = $derived(showEpisodeTitle ? episodeTitleOf(file.filename, file.cleaned) : "");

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
   * conseillée, H.264, HDR perdu) : seulement si le réglage d'alerte demande la teinte (« badge seulement » = aucun liseré).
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

  const percent = $derived(isCurrentEncoding && encoder.progress ? Math.max(0, Math.min(100, encoder.progress.percent)) : null);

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
  class="tile {variant === 'tiles' ? 'tile--v' : ''} {selected ? 'tile--sel' : ''} {isFocused ? 'tile--focus' : ''} {isCurrentEncoding ? 'tile--run' : ''} {justDone ? 'tile--done' : ''} {rowFlash.has(file.path) ? 'tile--hit' : ''} {isCurrentEncoding && encoder.paused ? 'tile--paused' : ''} {edge ? `tile--edge-${edge}` : ''}"
  data-file-path={file.path}
  tabindex={tabStop ? 0 : -1}
  aria-pressed={selected}
  title={name}
  onclick={(e) => onclick(e, file)}
  ondblclick={(e) => ondblclick(e, file)}
  oncontextmenu={(e) => oncontextmenu(e, file)}
>
  <span class="tile-img" use:visible>
    {#if posterUrl}
      <img use:fadeIn src={posterUrl} alt="" draggable="false" loading="lazy" onerror={() => (failedPoster = posterUrl)} />
    {:else if thumb?.status === "ok"}
      <img use:fadeIn class:tile-veiled={spoilerGuard.blur} src={thumb.src} alt="" draggable="false" />
    {:else if thumb?.status === "error"}
      <ImageOff class="tile-ph" aria-hidden="true" />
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
    {#if durationClock && percent === null}
      <span class="tile-dur"><span class="sr-only">Durée </span>{durationClock}</span>
    {/if}
    {#if percent !== null}
      <span class="tile-prog" role="progressbar" aria-label="Encodage" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(percent)}>
        <span class="tile-prog-fill progress-fill" style:transform="scaleX({percent / 100})"></span>
      </span>
    {/if}
  </span>
  <span class="tile-body">
    <span class={["tile-name", fromEpisode && "tile-name--ep"]} title={name}><span class="tile-name-head">{nameParts.head}</span>{#if nameParts.tail}<span class="tile-name-tail">{nameParts.tail}</span>{/if}</span>
    {#if showEpisodeTitle}<span class="tile-ep" title={epTitle || undefined}>{epTitle || "\u00a0"}</span>{/if}
    <!-- Ligne 2 : tailles (source → sortie estimée). -->
    <span class="tile-meta tile-meta--size">
      <span class="tile-info" title={estimate ? estimateTitle(estimate) : undefined}>
        {sizeFrom || "\u00a0"}{#if estimate?.kind === "encode"}<span class="tile-size-arrow" aria-hidden="true">→</span><span class="tile-size-out"><span class="sr-only">, sortie estimée </span>≈&nbsp;{formatSize(estimate.expectedMb, 0)}</span>{/if}
      </span>
    </span>
    <!-- Ligne 3 : état à gauche, gain à droite (« Prêt … ≈ −55 % »). Sans état à dire : la méta (« 1080p · 47m »). -->
    <span class="tile-meta tile-meta--state">
      {#if badge}
        <span class="tile-state tile-state--{badge.tone} {justDone && badge.tone === 'success' ? 'anim-done-in' : ''}" title={badge.title}>
          {#if badge.tone === "danger"}<CircleX class="ico-sm" aria-hidden="true" />{:else if badge.tone === "warn"}<TriangleAlert class="ico-sm" aria-hidden="true" />{:else if badge.tone === "success"}<CircleCheck class="ico-sm" aria-hidden="true" />{/if}
          <span class="tile-state-text">{badge.text}</span>
        </span>
      {:else if file.status === "ready" && !isPending}
        <span class="tile-info tile-info--state">Prêt{#if estimate?.kind === "copy"}{" · copie"}{/if}</span>
        {#if readyGain}<span class="tile-size"><span class="sr-only">gain estimé </span>≈&nbsp;{readyGain}</span>{/if}
      {:else}
        <span class="tile-info tile-info--state">{meta.info || "\u00a0"}</span>
      {/if}
    </span>
    {#if audioB && subsB && (!audioB.empty || !subsB.empty)}
      <span class="tile-langs">
        <span class="tile-lang" title={audioB.title}><Volume2 class="ico-sm" aria-hidden="true" /><span class="sr-only">Audio : </span><span class:tile-lang--off={!audioB.empty && audioB.chips[0].excluded}>{audioB.empty ? "—" : langSummaryLabel(audioB)}</span></span>
        <span class="tile-lang" title={subsB.title}><Captions class="ico-sm" aria-hidden="true" /><span class="sr-only">Sous-titres : </span><span class:tile-lang--off={!subsB.empty && subsB.chips[0].excluded}>{subsB.empty ? "—" : langSummaryLabel(subsB)}</span></span>
      </span>
    {/if}
  </span>
</Button>

<style>
  /* Cellule : vignette à gauche, texte à droite ; aucune bordure au repos. Survol, sélection et focus se dessinent sur
     une plaque arrondie (::before, rayon du réglage « Arrondi des coins ») ; seule la cellule active (sélectionnée, en
     cours) prend une bordure. `isolation` garde la plaque sous le contenu. */
  :global(.btn.tile) {
    display: grid; grid-template-columns: calc(var(--cell-thumb, 96px) * var(--grid-k, 1)) minmax(0, 1fr); align-items: center; gap: var(--sp-5);
    width: 100%; height: auto; min-height: 0; padding: var(--sp-5) var(--sp-6) var(--sp-5) var(--sp-5);
    border: 0; border-radius: 0;
    text-align: left; font-weight: 400; position: relative; isolation: isolate;
  }
  /* Vignette : image pleine largeur au-dessus, texte dessous (aligné à gauche). */
  :global(.btn.tile.tile--v) {
    grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: var(--sp-3);
    padding: var(--sp-4);
  }
  :global(.btn.tile:hover:not(:disabled)), :global(.btn.tile:not(:disabled):active) { background-image: none; }
  :global(.btn.tile::before) {
    content: ""; position: absolute; inset: var(--sp-1); z-index: -1; border-radius: var(--radius-md); pointer-events: none;
  }
  :global(.btn.tile:hover:not(:disabled)::before) { background: var(--row-hover); }
  :global(.btn.tile--sel::before), :global(.btn.tile--run::before) { background: var(--row-selected); border: 1px solid var(--color-accent); }
  /* Fichier courant en vignette (maquette L1-04) : contour d'accent autour de l'image au lieu de l'anneau sur la plaque. */
  :global(.btn.tile--v.tile--focus::before) { box-shadow: none; }
  :global(.btn.tile--v.tile--focus) .tile-img { outline: 2px solid var(--color-accent); outline-offset: 0; }
  :global(.btn.tile--focus::before) { box-shadow: var(--sh-focus-ring); }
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
    content: ""; position: absolute; left: var(--sp-1); top: var(--sp-5); bottom: var(--sp-5); width: 3px;
    border-radius: 2px; background: var(--color-warning); pointer-events: none;
  }
  :global(.btn.tile--edge-danger::after) { background: var(--color-danger); }
  /* Vignette : le liseré d'état passe sous l'image, le long du texte. */
  :global(.btn.tile--v.tile--edge-danger::after), :global(.btn.tile--v.tile--edge-warn::after) { top: auto; height: var(--sp-7); bottom: var(--sp-4); }

  .tile-img {
    position: relative; display: flex; align-items: center; justify-content: center;
    aspect-ratio: 16 / 9; width: 100%; overflow: hidden;
    border-radius: var(--radius-sm); background: var(--color-layer-2);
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
  :global(html[data-qd~="tile-poster"] .btn.tile:not(.tile--v)) { grid-template-columns: calc(var(--cell-thumb, 96px) * var(--grid-k, 1) * 0.6) minmax(0, 1fr); }
  /* Espacement (Affichage de la file) : « Serré » réduit la marge intérieure des cellules (l'écart entre cellules est
     réglé par FileTable). */
  :global(html[data-qd~="gap-tight"] .btn.tile) { padding: var(--sp-3) var(--sp-4) var(--sp-3) var(--sp-3); }
  :global(html[data-qd~="gap-tight"] .btn.tile.tile--v) { padding: var(--sp-2); }
  /* Infos sous l'image masquées par l'utilisateur. */
  :global(html[data-qd~="tile-size-off"]) .tile-meta--size,
  :global(html[data-qd~="tile-state-off"]) .tile-state,
  :global(html[data-qd~="tile-state-off"]) .tile-info--state,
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
  .tile-ep { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tile-name { display: flex; min-width: 0; white-space: pre; font-size: var(--fs-sm); color: var(--color-text); }
  /* Tête (titre) : jusqu'à la moitié de la carte ; queue (épisode…) : le reste. Chacune se termine par « … » si besoin. */
  .tile-name-head, .tile-name-tail { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .tile-name-head { max-width: 50%; }
  /* Nom court, sans queue : la tête prend toute la largeur (sinon « Heart of the Beast (… » sur une carte à moitié vide). */
  .tile-name-head:only-child { max-width: none; }
  /* Nom à partir de l'épisode : seule la tête se coupe, l'extension reste entière. */
  .tile-name--ep .tile-name-head { max-width: none; }
  .tile-name--ep .tile-name-tail { flex: none; }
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
