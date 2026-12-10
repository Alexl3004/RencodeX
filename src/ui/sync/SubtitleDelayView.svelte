<!--
  SubtitleDelayView — caler un sous-titre du fichier sur la parole : sous-titre INTERNE (`streamIndex`) ou EXTERNE déjà
  ajouté (`externalPath`). Affiché EN PLACE dans la colonne centrale (SyncShell, direction Studio).
  - Décalage seul (cas courant) : interne → corrections de pistes (`sub_delay_ms`) ; externe → `offset_ms`
    (`updateExternalSubOffset`). Le Rust l'applique à l'encodage par `-itsoffset`. « Appliquer » l'écrit.
  - Méthodes (SubtitleMethods, sous la vidéo) : caler sur une réplique (décalage), deux points et cadence (échelle).
  - Échelle ≠ 1 : `-itsoffset` ne sait pas étirer une piste. « Créer un sous-titre externe calé » enregistre le SRT corrigé
    (`saveToDisk`, comme pour un sous-titre téléchargé) et l'ajoute au fichier comme sous-titre externe
    (`addExternalSub`) ; un externe calé ainsi REMPLACE l'ancien. Pour une piste interne, l'originale reste cochée :
    à décocher dans Pistes.
  - Édition des répliques (liste des répliques, frise, nettoyage) : texte, temps, ajout, coupe, fusion, suppression, nettoyage.
    Des répliques modifiées ne peuvent pas passer par `-itsoffset` : même chemin que l'échelle (sous-titre externe).
    Le brouillon d'édition est conservé si l'on quitte le calage sans annuler (`setSubtitleEdits`).
  - Aperçu : interne extrait en SRT (`extract_embedded_subtitle`, cache disque), externe lu tel quel ; texte en surimpression,
    frise « origine / calé ». Sous-titre image (PGS, VobSub) : réglage du décalage à l'aveugle (valeur numérique).
  - ← File d'attente / Échap reviennent à la file sans rien perdre (`audioSyncSessions`).
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Flyout, MenuItem, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { Captions, ChevronDown, Layers, Plus } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay, trackDelayMs } from "#lib/stores/encoding/trackEdits";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";
  import { clampDelayMs, describeDelay, subtitleRankOf } from "#lib/subtitles/trackDelayModel";
  import { dropAudioSession, externalSubDelaySessionKey, getAudioSession, getSubtitleEdits, setSubtitleEdits, subtitleDelaySessionKey } from "#lib/audio/audioSyncSessions.svelte";
  import { createSyncStore } from "#lib/subtitles/syncStore.svelte";
  import { rememberCues, useStage } from "#lib/sync/studioStage.svelte";
  import { buildSaveOptions } from "#lib/subtitles/syncModel";
  import { fileNameOf, type SaveOutputPath } from "#lib/subtitles/saveModel";
  import { defaultSubTitle } from "#lib/stores/files/externalSub";
  import { audioOptionsFromStreams } from "#lib/inspector/playerTracks";
  import { langName } from "#lib/stores/naming";
  import { rememberListenTrack } from "#lib/sync/listenTrack";
  import type { AppFile } from "#lib/stores/types";
  import SyncShell from "./SyncShell.svelte";
  import SeriesDelayModal from "./SeriesDelayModal.svelte";
  import type { SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { seriesDelayPlan } from "#lib/sync/seriesNav";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import StudioPlayer from "./StudioPlayer.svelte";
  import CueMenuItems from "./CueMenuItems.svelte";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import DelayBar from "./DelayBar.svelte";
  import SubtitleMethods from "./SubtitleMethods.svelte";
  import SubtitleFileForm from "./SubtitleFileForm.svelte";
  import CueList from "./CueList.svelte";

  interface Props {
    file: AppFile;
    /** Index de flux SOURCE du sous-titre interne à caler (même clé que `track_edits`). Ignoré si `externalPath` est fourni. */
    streamIndex?: number;
    /** Chemin du sous-titre EXTERNE (déjà ajouté au fichier) à caler ; absent = sous-titre interne `streamIndex`. */
    externalPath?: string;
    onclose: () => void;
  }
  let { file, streamIndex = -1, externalPath, onclose }: Props = $props();

  const ext = untrack(() => (externalPath ? (file.external_subs?.find((s) => s.path === externalPath) ?? null) : null));
  const isExternal = untrack(() => externalPath !== undefined);
  const stream = untrack(() => (isExternal ? null : (file.streams.find((s) => s.index === streamIndex && s.codec_type === "subtitle") ?? null)));
  const rank = untrack(() => (isExternal ? null : subtitleRankOf(file.streams, streamIndex)));
  const extra = untrack(() => (stream ? (file.stream_extras?.find((x) => x.index === streamIndex) ?? null) : null));
  /** La cible existe encore (flux du fichier, ou sous-titre externe toujours associé). */
  const target = isExternal ? ext !== null : stream !== null && rank !== null;
  /** Valeur actuellement écrite (corrections du fichier, ou `offset_ms` de l'externe) : point de retour. */
  const savedMs = untrack(() =>
    isExternal ? (ext?.offset_ms ?? 0) : trackDelayMs(encoder.trackEdits[file.path]?.edits[String(streamIndex)], "subtitle"),
  );
  const trackKey = untrack(() => (isExternal ? `external:${externalPath}` : `subtitle:${streamIndex}`));

  const key = untrack(() => (isExternal ? externalSubDelaySessionKey(file.path, externalPath ?? "") : subtitleDelaySessionKey(file.path, streamIndex)));
  const session = untrack(() => getAudioSession(key, savedMs));
  const sync = createSyncStore();
  const stage = useStage();
  const video = stage.video;

  /** Message quand l'aperçu du texte est impossible (sous-titre image, ffmpeg…). */
  let previewError = $state<string | null>(null);
  let extracting = $state(true);
  const textReady = $derived(sync.status === "ready" && !previewError);
  const scaled = $derived(textReady && sync.scale !== 1);
  const edited = $derived(textReady && sync.edited);
  /** Échelle ou répliques modifiées : il faut un nouveau fichier de sous-titre (externe). */
  const needsFile = $derived(scaled || edited);
  const dirty = $derived(session.delayMs !== savedMs || needsFile);

  // Piste audio entendue pendant le calage (écoute seulement : la piste n'est pas modifiée), mémorisée par fichier.
  const audioOptions = untrack(() => audioOptionsFromStreams(file.streams, langName));
  // Piste écoutée : celle de la scène (commune au calage audio), changée ici par le choix de la barre de décalage.
  const listenRank = $derived(stage.listenRank);
  async function pickAudio(rank: number) {
    stage.listenRank = rank;
    rememberListenTrack(file.path, rank);
  }

  onMount(() => {
    if (!target) { extracting = false; return; }
    void (async () => {
      try {
        // Piste ASS/SSA : extraite telle quelle (styles conservés, éditables) ; les autres en SRT.
        const keepAss = /^(ass|ssa)$/i.test(stream?.codec_name ?? "");
        const srtPath = ext ? ext.path : await invoke<string>("extract_embedded_subtitle", { sourcePath: file.path, subRank: rank, keepAss });
        await sync.open({ videoPath: file.path, fileId: 0, knownPath: srtPath });
        if (sync.status === "error") previewError = sync.error ?? "Sous-titre illisible.";
        else sync.restoreEdits(getSubtitleEdits(key));
      } catch (e) {
        previewError = e instanceof Error ? e.message : String(e);
      } finally {
        extracting = false;
      }
    })();
  });
  onDestroy(() => {
    session.resumeMs = sync.currentTimeMs > 0 ? sync.currentTimeMs : null;
    if (!finished) setSubtitleEdits(key, sync.editSnapshot());
    sync.close();
  });
  // Répliques gardées pour la rangée Sous-titres de la frise quand un autre outil est affiché.
  $effect(() => { if (textReady) rememberCues(file.path, "", sync.currentTrack.cues); });

  // Le texte affiché suit le décalage en cours (le chargement remet le calage à zéro : on le réapplique une fois prêt).
  $effect(() => {
    if (sync.status !== "ready") return;
    const ms = session.delayMs;
    untrack(() => { if (sync.offsetMs !== ms) sync.setOffset(ms); });
  });

  /** Vrai après Appliquer / Annuler / Créer : la session est close, aucun brouillon d'édition à garder. */
  let finished = false;

  function setDelay(ms: number) { session.delayMs = clampDelayMs(ms); }
  /** Une méthode de calage a fixé le décalage dans le store : le brouillon le reprend. */
  function fromTools() { session.delayMs = clampDelayMs(sync.offsetMs); }

  function apply(others = 0) {
    if (!target || needsFile) return;
    if (ext) {
      filesStore.updateExternalSubOffset(file.path, ext.path, session.delayMs);
    } else {
      const base = encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS;
      // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé (décalage remis à 0 compris).
      encoder.setFileTrackEdits(file.path, normalizeTrackEdits(setTrackDelay(base, streamIndex, "subtitle", session.delayMs), file.streams));
    }
    notice.show(
      others > 0 ? `Décalage du sous-titre appliqué à ${filesLabel(others + 1)} : ${describeDelay(session.delayMs)}.`
        : session.delayMs === 0 ? "Décalage du sous-titre retiré." : `Décalage du sous-titre appliqué : ${describeDelay(session.delayMs)}.`,
    );
    finished = true;
    dropAudioSession(key);
    onclose();
  }

  // ── Série : le décalage global recopié sur le sous-titre équivalent des autres fichiers (SeriesDelayModal) ──
  const seriesReq = $derived<SyncRequest>(isExternal ? { kind: "external", path: file.path, externalPath: externalPath ?? "" } : { kind: "subtitle", path: file.path, streamIndex: streamIndex ?? -1 });
  const seriesCount = $derived(seriesReq ? seriesDelayPlan(encoder.files, displayOrder.paths, file, seriesReq).targets.length : 0);
  let seriesOpen = $state(false);

  // ── Conversion en sous-titre externe calé (échelle ≠ 1) ──────────────────────────────────────────
  const initLang = untrack(() => ext?.language || stream?.language || "und");
  const initForced = untrack(() => !!extra?.forced_flag);
  const initSdh = untrack(() => !!extra?.hearing_impaired_flag);
  const form = $state<{ lang: string; title: string; forced: boolean; sdh: boolean; outputPath: SaveOutputPath; customDir: string }>({
    lang: initLang,
    title: untrack(() => ext?.title?.trim() || stream?.title?.trim() || defaultSubTitle(initLang, { forced: initForced, sdh: initSdh })),
    forced: initForced,
    sdh: initSdh,
    outputPath: "next-to-video",
    customDir: "",
  });
  const outputDir = $derived((settingsConfig.form.default_output_dir ?? "").trim());
  let converting = $state(false);
  let createOpen = $state(false);

  async function pickDir(): Promise<boolean> {
    try {
      const dir = await invoke<string | null>("choose_subtitle_dir");
      if (!dir) return false;
      form.customDir = dir;
      return true;
    } catch (e) {
      notice.show(`Dossier inaccessible : ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  async function confirmReplace(name: string): Promise<boolean> {
    const text = `Le fichier ${name} existe déjà. Remplacer ?`;
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Créer un sous-titre calé", kind: "warning", okLabel: "Remplacer", cancelLabel: "Garder les deux" });
    } catch {
      return window.confirm(text);
    }
  }
  async function convert() {
    if (!textReady || converting) return;
    converting = true;
    try {
      const r = await sync.saveToDisk(buildSaveOptions(form), { outputDir, outputName: file.output_name, confirmReplace });
      if (!r.ok) { notice.show(`Création impossible : ${r.error}`, { ms: 8000 }); return; }
      if (ext) filesStore.removeExternalSub(file.path, ext.path);
      filesStore.addExternalSub(file.path, { path: r.path, language: form.lang, title: form.title.trim(), codec: /\.ass$/i.test(r.path) ? "ass" : "subrip", offset_ms: 0 });
      const current = filesStore.subSelFor(file);
      if (!current.has(form.lang)) filesStore.setFileLangSel(file.path, null, new Set([...current, form.lang]));
      finished = true;
      dropAudioSession(key);
      notice.show(
        ext ? `Sous-titre calé : ${fileNameOf(r.path)} remplace l'ancien.` : `Sous-titre calé ajouté : ${fileNameOf(r.path)}. Décochez la piste d'origine dans Pistes.`,
        ext ? undefined : { action: { label: "Ouvrir Pistes", run: () => inspector.setActiveTab("pistes") }, ms: 8000 },
      );
      onclose();
    } finally {
      converting = false;
    }
  }

  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Le calage en cours sera perdu.";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Caler le sous-titre", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }
  async function cancel() {
    if (dirty && !(await confirmDiscard())) return;
    finished = true;
    dropAudioSession(key);
    onclose();
  }

  // ── Raccourcis (mêmes touches que le calage des sous-titres) ─────────────────────────────────────
  function toggleVideo() {
    const el = document.querySelector<HTMLVideoElement>(".studio-frame video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
  const nudge = (delta: number) => setDelay(session.delayMs + delta);
  const ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": toggleVideo,
    "sub-back-5s": () => sync.stepTime(-5000),
    "sub-forward-5s": () => sync.stepTime(5000),
    "sub-volume-up": () => playerVolume.step(VOLUME_STEP),
    "sub-volume-down": () => playerVolume.step(-VOLUME_STEP),
    "sub-mute": () => playerVolume.toggleMute(),
    "sub-seek-start": () => sync.stepTime(-sync.currentTimeMs),
    "sub-seek-end": () => sync.stepTime(endMs() - sync.currentTimeMs),
    "sub-offset-minus-100": () => nudge(-100),
    "sub-offset-plus-100": () => nudge(100),
    "sub-offset-minus-1s": () => nudge(-1000),
    "sub-offset-plus-1s": () => nudge(1000),
    "sub-add": () => (needsFile ? void convert() : stage.applyAll()),
    "sub-undo": () => sync.undo(),
    "sub-redo": () => sync.redo(),
  };
  const SHORTCUT_IDS: ShortcutId[] = ["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-volume-up", "sub-volume-down", "sub-mute", "sub-seek-start", "sub-seek-end", "sub-offset-minus-100", "sub-offset-plus-100", "sub-offset-minus-1s", "sub-offset-plus-1s", "sub-add", "sub-undo", "sub-redo"];

  const endMs = () => Math.max(0, Math.round(file.duration_secs * 1000) - 2000);

  function onKeydown(e: KeyboardEvent) {
    if (e.repeat && e.key === "Enter") return;
    if (shortcutsStore.capturing) return;
    // Calage ouvert : le clavier est pour lui même si le focus est resté sur la liste ou l'inspecteur (hors saisie).
    const zone = viewKeyTarget(e.target, document.querySelector(".studio-frame"));
    if (!zone.owns) return;
    // Studio sans onglets : seul l’outil qui a la main traite le clavier (sauf ses touches rapides).
    if (!stage.ownsKey("subtitle", e.key)) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    if (!hit) return;
    const run = ACTIONS[hit.id];
    if (!run) return;
    const typing = isEditableTarget(e.target);
    if (typing && !pressed.ctrl) return;
    if (typing && (hit.id === "sub-undo" || hit.id === "sub-redo")) return; // annulation native du champ
    if (typing && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if ((e.target as HTMLElement | null)?.closest?.("[role='slider'], [role='listbox']") && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if (zone.inside && !pressed.ctrl && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']") && pressed.key === " ") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!zone.inside) document.querySelector<HTMLElement>(".studio-frame")?.focus({ preventScroll: true });
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });

  const firstCueMs = $derived(sync.originalTrack.cues[0]?.startMs ?? 0);

  // ── Studio sans onglets : l'outil Sous-titres se déclare à la scène (rangée Sous-titres, colonne, barre, appliquer) ──
  function discard() { finished = true; dropAudioSession(key); }
  stage.register(() => ({
    id: "subtitle",
    label: "Sous-titres",
    side,
    controls: delayBar,
    extra: needsFile || seriesCount > 0 ? extraActions : undefined,
    host: sync,
    help: SHORTCUT_IDS,
    // Répliques ou échelle modifiées : « Appliquer » ne peut pas l'écrire (voir « Créer un sous-titre externe »).
    dirty: !!target && dirty && !needsFile,
    apply: () => apply(),
    discard,
    note: !target ? (isExternal ? "Ce sous-titre externe n'est plus associé au fichier." : "Cette piste n'est plus un sous-titre du fichier.") : null,
    player: {
      resumeMs: session.resumeMs,
      startAtMs: firstCueMs > 0 ? Math.max(0, firstCueMs - 500) : null,
      overlay: textReady ? sync.currentTrack : null,
      display: sync.display,
      // Rien à signaler (ni modifié, ni échelle, ni décalage) : pas de pastille, comme la vue audio (la barre dit déjà « Aucun décalage »).
      badge: [edited && "Modifié", scaled ? `Échelle ${sync.scale.toFixed(4)} · ${describeDelay(sync.offsetMs)}` : session.delayMs !== 0 && `Décalé · ${describeDelay(session.delayMs)}`].filter(Boolean).join(" · "),
      before: textReady ? sync.originalTrack.cues : null,
      after: textReady ? sync.currentTrack.cues : null,
      selected: sync.selectedCueIndex,
      onpick: (i) => { sync.selectCue(i); sync.setTimeMs(sync.currentTrack.cues[i].startMs); },
      onretime: textReady ? (i, s, e) => void sync.setCueTimes(i, s, e) : undefined,
      contextItems: textReady ? cueCtx : undefined,
    },
  }));
</script>


  {#snippet extraActions()}
    {#if needsFile}
      <Flyout label="Créer un sous-titre externe" bind:open={createOpen} variant="primary" placement="bottom-end" width={380} title="Vérifier la langue, le titre et la destination du sous-titre corrigé (Ctrl+Entrée le crée directement)">
        {#snippet trigger()}Créer un sous-titre externe<ChevronDown class="ico" aria-hidden="true" />{/snippet}
        <Note tone="info">{edited ? "Des répliques modifiées" : "Une échelle"} ne peu{edited ? "vent" : "t"} pas s'appliquer à {isExternal ? "ce sous-titre" : "une piste interne"} à l'encodage : le sous-titre corrigé est enregistré puis ajouté au fichier{isExternal ? " à la place de l'ancien" : " (décochez ensuite la piste d'origine dans Pistes)"}.</Note>
        <SubtitleFileForm bind:lang={form.lang} bind:title={form.title} bind:forced={form.forced} bind:sdh={form.sdh} bind:outputPath={form.outputPath} customDir={form.customDir} {outputDir} onpickdir={pickDir} />
        <div class="add-foot">
          <Button size="sm" variant="primary" busy={converting} onclick={() => { createOpen = false; void convert(); }} title="Enregistrer le sous-titre corrigé et l'ajouter au fichier (Ctrl+Entrée)">Créer et ajouter</Button>
        </div>
      </Flyout>
    {:else}
      {#if seriesCount > 0}
        <Button size="md" variant="ghost" disabled={!target} onclick={() => (seriesOpen = true)} title="Appliquer ce décalage au sous-titre équivalent d'autres fichiers de la file (une saison, par exemple)"><Layers class="ico" aria-hidden="true" />Sous-titre à la série…</Button>
      {/if}
    {/if}
  {/snippet}

  {#snippet side()}
    {#if extracting}
      <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Lecture du sous-titre…</p>
    {:else if previewError}
      <div class="state"><Note tone="warn">{previewError} Le décalage reste réglable (valeur numérique, sous la vidéo) et sera appliqué à l'encodage.</Note></div>
    {:else if textReady}
      <CueList {sync} mp4={encoder.container === "mp4"} />
      <section class="calage" aria-label="Caler sur la parole">
        <h3>Caler sur la parole</h3>
        <p>Sélectionnez une réplique, placez la lecture où elle est dite, puis :</p>
        <div class="calage-row">
          <SubtitleMethods {sync} onapplied={fromTools}>
            {#snippet scaleNote()}
              <Note tone="info">Une échelle ne peut pas s'appliquer à {isExternal ? "ce sous-titre" : "une piste interne"} à l'encodage : « Créer un sous-titre externe » enregistre le sous-titre corrigé et l'ajoute au fichier.</Note>
            {/snippet}
          </SubtitleMethods>
        </div>
      </section>
    {/if}
    <p class="hint">{isExternal ? "Enregistré avec le sous-titre externe ; appliqué à l'encodage." : "Écrit dans les corrections du fichier ; appliqué à l'encodage (copie ou ré-encodage)."}</p>
  {/snippet}

{#if seriesOpen && seriesReq}
  <SeriesDelayModal {file} request={seriesReq} delayMs={session.delayMs} what="ce sous-titre" onclose={() => (seriesOpen = false)}
    onapplied={(n) => { seriesOpen = false; apply(n); }} />
{/if}

{#snippet cueCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "cue"}
    <CueMenuItems {sync} index={t.index} run={(fn) => act(() => { sync.selectCue(t.index); const m = fn(t.index); if (m) notice.show(m); })} />
  {:else if t.kind === "empty"}
    <MenuItem onclick={() => act(() => { sync.setTimeMs(t.ms); const m = sync.insertCueAtPlayhead(); if (m) notice.show(m); })}>
      <Plus class="ico-sm shrink-0" /> Nouvelle réplique ici
    </MenuItem>
  {/if}
{/snippet}

{#snippet delayBar()}
  <DelayBar kind="subtitle" delayMs={session.delayMs} initialMs={savedMs} onchange={setDelay} {audioOptions} audio={listenRank} onaudio={(r) => void pickAudio(r)} />
{/snippet}

<style>
  /* Maquette L3-07 : « Caler sur la parole » sous la liste des répliques. */
  .calage { flex: none; display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5) var(--sp-5) var(--sp-6); border-top: 1px solid var(--color-border); }
  .calage h3 { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .calage p { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .calage-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
  .add-foot { display: flex; justify-content: flex-end; gap: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  .state { display: flex; align-items: center; gap: var(--sp-3); margin: 0; padding: var(--sp-4) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); border-bottom: 1px solid var(--color-border); }
  .hint { flex: none; margin: 0; padding: var(--sp-3) var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
